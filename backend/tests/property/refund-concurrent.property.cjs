/**
 * 性质测试 007：并发/连续退款不超退
 *
 * 不变量：
 *   I-M4 累计退款 <= payable；成功响应金额之和 === 最终 refunded_amount
 *   I-M2 每次实际退款都刷新 last_refunded_at
 *
 * 历史缺陷：退款更新未带乐观锁，并发退款可双写；部分退款终态判断错误。
 *
 * 运行：PROP_SEED=20261207 node tests/property/refund-concurrent.property.cjs
 */
'use strict';

process.env.DB_PATH = '/tmp/starclass-property-refund-concurrent.db';
process.env.NODE_ENV = 'test';
const fs = require('fs');
for (const f of [process.env.DB_PATH, process.env.DB_PATH + '-wal', process.env.DB_PATH + '-shm']) {
  try { fs.rmSync(f); } catch (e) { /* ignore */ }
}

const { bootstrap } = require('../_bootstrap.cjs');
bootstrap('/tmp/starclass-property-refund-concurrent');
const db = require('../../db');
const ordersRouter = require('../../routes/orders');
const orderSrc = fs.readFileSync(require.resolve('../../routes/orders'), 'utf8');

function getHandler(router, method, p) {
  for (const layer of router.stack) {
    if (!layer.route || layer.route.path !== p || !layer.route.methods[method]) continue;
    return layer.route.stack[layer.route.stack.length - 1].handle;
  }
  throw new Error(`未找到处理器 ${method} ${p}`);
}
function mockRes() {
  const r = { statusCode: 200, body: null };
  r.status = (code) => { r.statusCode = code; return r; };
  r.json = (payload) => { r.body = payload; return r; };
  return r;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randInt = (rand, min, max) => Math.floor(rand() * (max - min + 1)) + min;

const now = Date.now();
db.prepare("INSERT OR IGNORE INTO students (id, name, status, created_at, updated_at) VALUES ('stu_prop', '性质学员', 'active', ?, ?)").run(now, now);
db.exec('DELETE FROM payments; DELETE FROM orders;');

const insOrder = db.prepare(`
  INSERT INTO orders (id, order_no, user_id, student_id, student_name, order_type, items,
    total_amount, discount_amount, payable_amount, refunded_amount, status, paid_at, last_refunded_at, created_at, updated_at)
  VALUES (?, ?, 'parent_openid', 'stu_prop', '性质学员', 'membership', '[]', ?, 0, ?, 0, 'paid', ?, 0, ?, ?)
`);
const insPayment = db.prepare(`
  INSERT INTO payments (id, order_id, order_no, user_id, amount, channel, status, paid_at, created_at)
  VALUES (?, ?, ?, 'parent_openid', ?, 'cash', 'success', ?, ?)
`);

const BASE_SEED = Number(process.env.PROP_SEED) || Math.floor(Math.random() * 1e9);
console.log(`PROP_SEED=${BASE_SEED}`);
const rand = mulberry32(BASE_SEED);
let failed = 0;
let checks = 0;
// 单进程顺序调用无法稳定制造「两请求都读到旧 refunded_amount」；锁住乐观锁谓词，移除即变红。
if (!orderSrc.includes('WHERE id = ? AND COALESCE(refunded_amount, 0) = ?')) {
  failed++; console.log('[FAIL] 退款乐观锁谓词缺失');
}
checks += 1;

(async () => {
  for (let i = 0; i < 25; i++) {
    const payable = randInt(rand, 1000, 200000);
    const orderId = `RC_${i}`;
    const orderNo = `RCN_${i}`;
    insOrder.run(orderId, orderNo, payable, payable, now - 86400000, now, now);
    insPayment.run(`RCP_${i}`, orderId, orderNo, payable, now - 86400000, now);

    const attempts = [];
    const n = randInt(rand, 2, 4);
    for (let j = 0; j < n; j++) {
      attempts.push(randInt(rand, 1, Math.max(1, Math.floor(payable * 0.6))));
    }

    const results = [];
    await Promise.all(attempts.map((amount) => Promise.resolve().then(() => {
      const res = mockRes();
      getHandler(ordersRouter, 'post', '/:id/refund')(
        { headers: {}, params: { id: orderId }, body: { refundAmount: amount, confirmOverride: true, reason: 'property' },
          userRole: 'admin', openid: 'admin_openid' },
        res,
      );
      results.push({ amount, res });
    })));

    const after = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    const successes = results.filter((x) => x.res.body && x.res.body.code === 0 && x.res.body.data && x.res.body.data.refunded);
    const successSum = successes.reduce((s, x) => s + Number(x.res.body.data.refundAmount || 0), 0);
    const okAny = successes.length > 0;
    const okSum = successSum === Number(after.refunded_amount || 0);
    const okCap = Number(after.refunded_amount || 0) <= payable;
    const okStatus = Number(after.refunded_amount) >= payable
      ? after.status === 'refunded'
      : after.status === 'paid';
    const okTime = Number(after.refunded_amount) === 0 || after.last_refunded_at > 0;
    checks += 5;
    if (!okAny || !okSum || !okCap || !okStatus || !okTime) {
      failed++;
      console.log(`[FAIL] i=${i} payable=${payable} attempts=${JSON.stringify(attempts)}`);
      console.log('  successSum=', successSum, 'final=', after.refunded_amount, 'status=', after.status, 'last=', after.last_refunded_at);
      console.log('  results=', JSON.stringify(results.map((x) => ({ amount: x.amount, body: x.res.body }))));
    }
  }
  console.log(`\n并发/连续退款性质测试：${failed ? failed + ' FAIL' : `${checks}/${checks} PASS`}`);
  process.exit(failed ? 1 : 0);
})();
