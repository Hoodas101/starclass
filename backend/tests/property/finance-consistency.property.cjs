/**
 * 性质测试 002：合同负债 + 排名/营收守恒
 *
 * 不变量：
 *   I-M3 contractLiability === 全期已收净额 − 全期累计结转
 *   I-M7 Σ(by-sales.net) === summary.revenue.net（含空签单人/未分配桶）
 *
 * 历史缺陷：合同负债单侧 COALESCE 导致整行 NULL；排名排除空签单人导致
 * Σ排名 ≠ 本月净营收；退款按 paid_at 归集导致跨报表对不平。
 *
 * 运行：PROP_SEED=20261205 node tests/property/finance-consistency.property.cjs
 */
'use strict';

process.env.DB_PATH = '/tmp/starclass-property-finance-consistency.db';
process.env.NODE_ENV = 'test';
const fs = require('fs');
for (const f of [process.env.DB_PATH, process.env.DB_PATH + '-wal', process.env.DB_PATH + '-shm']) {
  try { fs.rmSync(f); } catch (e) { /* ignore */ }
}

const { bootstrap } = require('../_bootstrap.cjs');
bootstrap('/tmp/starclass-property-finance-consistency');
const db = require('../../db');
const financeRouter = require('../../routes/finance');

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

// 清空种子订单/结转，避免夹具数据污染期望值；隔离库内操作。
db.pragma('foreign_keys = OFF');
db.exec('DELETE FROM revenue_recognitions; DELETE FROM orders;');
db.pragma('foreign_keys = ON');

const insOrder = db.prepare(`
  INSERT INTO orders (id, order_no, student_id, student_name, order_type, items,
    total_amount, discount_amount, payable_amount, refunded_amount, status, salesperson,
    paid_at, last_refunded_at, created_at, updated_at, revenue_excluded)
  VALUES (?, ?, 'stu_prop', '性质学员', 'membership', '[]', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 0)
`);
const insRec = db.prepare(`
  INSERT INTO revenue_recognitions (id, order_id, student_id, schedule_id, amount, recognized_at, basis, created_at)
  VALUES (?, NULL, 'stu_prop', ?, ?, ?, 'property', ?)
`);

const BASE_SEED = Number(process.env.PROP_SEED) || Math.floor(Math.random() * 1e9);
console.log(`PROP_SEED=${BASE_SEED}`);
const rand = mulberry32(BASE_SEED);
const start = Date.UTC(2020, 0, 1);
const end = Date.UTC(2030, 11, 31, 23, 59, 59, 999);
const salesNames = ['张三', ' 张三 ', '', null, '李四', '李四 '];

let failed = 0;
const orders = [];
for (let i = 0; i < 60; i++) {
  const payable = randInt(rand, 0, 500000);
  const refunded = randInt(rand, 0, payable);
  const status = payable > 0 && refunded >= payable ? 'refunded' : 'paid';
  const paidAt = start + randInt(rand, 0, 3000) * 86400000;
  const refundAt = refunded > 0 ? start + randInt(rand, 0, 3000) * 86400000 : 0;
  const salesperson = salesNames[randInt(rand, 0, salesNames.length - 1)];
  const id = `CONS_${i}`;
  insOrder.run(id, `CONS_NO_${i}`, payable, payable, refunded, status, salesperson, paidAt, refundAt, paidAt, refundAt || paidAt);
  orders.push({ id, payable, refunded, status, paidAt, refundAt, salesperson });
}
let recognized = 0;
for (let i = 0; i < 30; i++) {
  const amount = randInt(rand, 0, 100000);
  recognized += amount;
  const at = start + randInt(rand, 0, 3000) * 86400000;
  insRec.run(`REC_${i}`, `SCH_${i}`, amount, at, at);
}

const gross = orders.reduce((s, o) => s + o.payable, 0);
const refunded = orders.reduce((s, o) => s + o.refunded, 0);
const net = gross - refunded;
const expectedLiability = net - recognized;

const summaryRes = mockRes();
getHandler(financeRouter, 'get', '/summary')(
  { headers: {}, params: {}, body: {}, userRole: 'admin', openid: 'admin_openid',
    query: { startDate: String(start), endDate: String(end) } },
  summaryRes,
);
const summary = summaryRes.body && summaryRes.body.data;
const sOk = !!summary
  && summary.revenue.gross === gross
  && summary.revenue.refunded === refunded
  && summary.revenue.net === net
  && summary.recognizedRevenue === recognized
  && summary.contractLiability === expectedLiability;
if (!sOk) {
  failed++;
  console.log('[FAIL] summary/合同负债', JSON.stringify({
    expected: { gross, refunded, net, recognized, liability: expectedLiability },
    actual: summary && { revenue: summary.revenue, recognized: summary.recognizedRevenue, liability: summary.contractLiability },
  }));
} else {
  console.log(`[PASS] 合同负债 gross=${gross} refunded=${refunded} net=${net} recognized=${recognized} liability=${expectedLiability}`);
}

const salesRes = mockRes();
getHandler(financeRouter, 'get', '/by-sales')(
  { headers: {}, params: {}, body: {}, userRole: 'admin', openid: 'admin_openid',
    query: { startDate: String(start), endDate: String(end) } },
  salesRes,
);
const list = (salesRes.body && salesRes.body.data && salesRes.body.data.list) || [];
const salesNet = list.reduce((s, x) => s + x.net, 0);
const salesRevenue = list.reduce((s, x) => s + x.revenue, 0);
const salesRefunded = list.reduce((s, x) => s + x.refunded, 0);
const salesOk = salesNet === net && salesRevenue === gross && salesRefunded === refunded;
if (!salesOk) {
  failed++;
  console.log('[FAIL] by-sales 守恒', JSON.stringify({ expected: { gross, refunded, net }, actual: { salesRevenue, salesRefunded, salesNet }, list }));
} else {
  console.log(`[PASS] 排名守恒 revenue=${salesRevenue} refunded=${salesRefunded} net=${salesNet}（${list.length} 组）`);
}

console.log(`\n合同负债/排名守恒性质测试：${failed ? failed + ' FAIL' : '2/2 PASS'}`);
process.exit(failed ? 1 : 0);
