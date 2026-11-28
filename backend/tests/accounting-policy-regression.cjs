/**
 * A01 会计口径裁决落地回归（离线，隔离库）
 *
 * 本套件不新设会计政策，只把已裁决并已实现的口径钉死，防止无意漂移：
 *   U5：收入按 paid_at 归属原月；退款按 last_refunded_at 归属退款发生月。
 *   U13/U14/U15：recognizedRevenue 按 recognized_at 落区间；
 *                contractLiability = 全期已收净额 − 全期累计结转（时点存量，不加日期条件）。
 *
 * 运行：node tests/accounting-policy-regression.cjs
 */
process.env.TZ = 'Asia/Shanghai';
process.env.DB_PATH = '/tmp/accounting_policy_test.db';
process.env.NODE_ENV = 'test';

const fs = require('fs');
for (const f of [process.env.DB_PATH, process.env.DB_PATH + '-wal', process.env.DB_PATH + '-shm']) {
  try { fs.rmSync(f); } catch (e) { /* ignore */ }
}

const db = require('../db');
const { now } = require('../utils');
const financeRouter = require('../routes/finance');

function getHandler(router, method, path) {
  for (const layer of router.stack) {
    if (!layer.route || layer.route.path !== path || !layer.route.methods[method]) continue;
    return layer.route.stack[layer.route.stack.length - 1].handle;
  }
  throw new Error(`未找到处理器: ${method.toUpperCase()} ${path}`);
}
function mockRes() {
  const r = { statusCode: 200, body: null };
  r.status = (code) => { r.statusCode = code; return r; };
  r.json = (payload) => { r.body = payload; return r; };
  return r;
}
function mockReq(query) {
  return { headers: {}, params: {}, query, body: {}, userRole: 'admin', openid: 'admin_openid' };
}
function call(path, query) {
  const res = mockRes();
  getHandler(financeRouter, 'get', path)(mockReq(query), res);
  if (res.body && res.body.code !== 0) throw new Error(`${path} 返回业务错误：${JSON.stringify(res.body)}`);
  return res.body && res.body.data;
}

const stamp = now();
const d = new Date(stamp);
const Y = d.getFullYear();
const M = d.getMonth();
const prevDate = new Date(Y, M - 1, 15, 12, 0, 0);
const curDate = new Date(Y, M, 15, 12, 0, 0);
const pad = (n) => String(n).padStart(2, '0');
const ym = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
const rangeOf = (date) => {
  const y = date.getFullYear();
  const m = date.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  return { year: y, month: m + 1, startDate: `${y}-${pad(m + 1)}-01`, endDate: `${y}-${pad(m + 1)}-${pad(last)}` };
};
const prev = rangeOf(prevDate);
const cur = rangeOf(curDate);

db.transaction(() => {
  db.prepare('INSERT OR IGNORE INTO users (id, openid, role, password, nickname) VALUES (?,?,?,?,?)')
    .run('u_admin', 'admin_openid', 'admin', 'x', 'Admin');
  db.prepare('INSERT OR IGNORE INTO students (id, name) VALUES (?,?)').run('stu_policy', '口径学员');
  // 上月支付 1000，本月退款 400（部分退款，订单仍为 paid）
  db.prepare(`INSERT INTO orders
    (id, order_no, student_id, order_type, payable_amount, discount_amount, refunded_amount,
     total_amount, status, paid_at, last_refunded_at, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run('ord_cross_month', 'AC001', 'stu_policy', 'membership', 1000, 0, 400, 1000,
      'paid', prevDate.getTime(), curDate.getTime(), prevDate.getTime(), curDate.getTime());
  // 上月消课结转 300；本月无结转
  db.prepare(`INSERT INTO revenue_recognitions
    (id, order_id, student_id, classes, amount, recognized_at, basis, created_at)
    VALUES (?,?,?,?,?,?,?,?)`)
    .run('rec_prev', 'ord_cross_month', 'stu_policy', 3, 300, prevDate.getTime(), 'test', prevDate.getTime());
})();

let failed = 0;
function rec(name, ok, detail) {
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : '  -> ' + (detail || '')}`);
  if (!ok) failed++;
}

const monthlyPrev = call('/monthly', { startDate: `${prev.year}-01-01`, endDate: `${prev.year}-12-31` });
const monthlyCur = call('/monthly', { startDate: `${cur.year}-01-01`, endDate: `${cur.year}-12-31` });
const prevRow = monthlyPrev.months[prev.month - 1];
const curRow = monthlyCur.months[cur.month - 1];
rec(`U5 收入归属支付月（${ym(prevDate)} = 1000）`, prevRow && prevRow.revenue === 1000, JSON.stringify(prevRow));
rec(`U5 退款归属退款月（${ym(curDate)} = 400）`, curRow && curRow.refunded === 400, JSON.stringify(curRow));
rec('U5 上月不背本月退款（prev.refunded = 0）', prevRow && prevRow.refunded === 0, JSON.stringify(prevRow));
rec('U5 本月不重复计收入（cur.revenue = 0）', curRow && curRow.revenue === 0, JSON.stringify(curRow));

const summaryPrev = call('/summary', { startDate: prev.startDate, endDate: prev.endDate });
const summaryCur = call('/summary', { startDate: cur.startDate, endDate: cur.endDate });
rec('U13/U14 结转按 recognized_at 落上月（300）', summaryPrev.recognizedRevenue === 300, String(summaryPrev.recognizedRevenue));
rec('U13/U14 本月无结转（0）', summaryCur.recognizedRevenue === 0, String(summaryCur.recognizedRevenue));
// 全期已收净额 1000-400=600，累计结转 300 → 负债 300；时点存量不随查询月份变化
rec('U15 合同负债为全期时点存量（600-300=300）', summaryCur.contractLiability === 300, String(summaryCur.contractLiability));
rec('U15 负债不随区间漂移（上月查询同为 300）', summaryPrev.contractLiability === 300, String(summaryPrev.contractLiability));

console.log(`\n会计口径裁决回归：${failed ? failed + ' FAIL' : '8/8 PASS'}`);
process.exit(failed ? 1 : 0);
