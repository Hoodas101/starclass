/**
 * GT-05 判别性回归：JWT 吊销校验 DB 异常时的 fail-open 风险显性化。
 *
 * 已批准决策：保持 fail-open（可用性优先），但必须输出可采集的结构化告警。
 * 本测试通过代理 db.prepare，让「token_version 吊销查询」抛错一次，验证：
 *   1) 请求仍被放行（语义未变，避免把 L3 决策偷偷改成 fail-closed）；
 *   2) 告警包含固定标记、稳定的告警码、openid 与路径；
 *   3) 告警次数仅一次，不重复刷屏。
 *
 * 运行：node tests/token-revocation-failopen-regression.cjs
 */
process.env.PORT = process.env.PORT || '3124';

const { bootstrap, resolveStaffIdentities } = require('./_bootstrap.cjs');
bootstrap('/tmp/edu-test-gt05');

const Module = require('module');
const realDb = require('../db');
const { generateToken } = require('../utils');
const { MARKER } = require('../utils/auth-alert');

const IDS = resolveStaffIdentities(realDb);
const tv = (realDb.prepare('SELECT token_version FROM users WHERE openid = ?').get(IDS.admin) || {}).token_version || 0;
const token = generateToken({ openid: IDS.admin, role: 'admin', tv });

let simulateOutage = true;
const proxyDb = new Proxy(realDb, {
  get(target, prop, receiver) {
    if (prop !== 'prepare') return Reflect.get(target, prop, receiver);
    return (sql) => {
      if (simulateOutage && /SELECT token_version, status FROM users WHERE openid = \?/.test(String(sql))) {
        simulateOutage = false;
        throw new Error('GT-05 simulated DB outage');
      }
      return target.prepare(sql);
    };
  },
});

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === './db' && parent && /server\.js$/.test(parent.filename)) return proxyDb;
  return originalLoad.apply(this, arguments);
};

const warns = [];
const originalWarn = console.warn;
console.warn = (...args) => { warns.push(args.map(String).join(' ')); };

const BASE = `http://localhost:${process.env.PORT}`;
const waitHealth = async (retries = 50) => {
  for (let i = 0; i < retries; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.status === 200) return true; } catch (e) {}
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
};

let pass = 0, fail = 0;
const rec = (name, ok, detail) => {
  if (ok) pass++; else fail++;
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : '  -> ' + (detail || '')}`);
};

(async () => {
  require('../server');
  if (!await waitHealth()) { console.error('服务器启动失败'); process.exit(2); }

  const res = await fetch(BASE + '/api/students', {
    headers: { Authorization: 'Bearer ' + token },
  });
  rec('DB 异常时保持 fail-open，请求不被拒绝', res.status === 200, `status=${res.status}`);

  const alerts = warns.filter((w) => w.includes(MARKER));
  rec('输出结构化 fail-open 告警', alerts.length === 1, `alerts=${alerts.length}`);
  let payload = null;
  try { payload = JSON.parse(alerts[0].slice(alerts[0].indexOf('{'))); } catch (e) { /* 下方断言会失败 */ }
  rec('告警码稳定可采集', !!payload && payload.code === 'AUTH_TOKEN_REVOCATION_FAIL_OPEN', alerts[0] || '无告警');
  rec('告警携带 openid 与请求路径',
    !!payload && payload.openid === IDS.admin && payload.path === '/api/students', JSON.stringify(payload));
  rec('告警携带原始错误信息', !!payload && /simulated DB outage/.test(payload.error), JSON.stringify(payload));

  console.warn = originalWarn;
  Module._load = originalLoad;
  realDb.close();
  console.log(`\nJWT fail-open 回归：${fail ? fail + ' FAIL' : `${pass}/${pass} PASS`}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.warn = originalWarn;
  Module._load = originalLoad;
  console.error('FATAL', e);
  process.exit(2);
});
