/**
 * 性质测试 001：财务汇总恒等式与退款归属月
 *
 * 不变量：
 *   I-M1 任一区间内 net === gross - refunded。
 *   I-M2 收入按 paid_at 归属支付月；退款按 last_refunded_at 归属退款月。
 *
 * 历史缺陷：全额退款订单被双扣、RFND 流水混入收入、退款按 updated_at 错月。
 *
 * 方法：随机 seed（可用 PROP_SEED 复现）生成 10 组订单/退款；每组同时查询
 * 「支付月」「退款月」「跨月合并区间」三种范围，并用独立计算的期望值交叉校验。
 *
 * 运行：node tests/property/finance-net.property.cjs
 * 复现：PROP_SEED=123456 node tests/property/finance-net.property.cjs
 */
'use strict';

process.env.DB_PATH = '/tmp/starclass-property-finance.db';
process.env.NODE_ENV = 'test';
const fs = require('fs');
for (const f of [process.env.DB_PATH, process.env.DB_PATH + '-wal', process.env.DB_PATH + '-shm']) {
  try { fs.rmSync(f); } catch (e) { /* ignore */ }
}

const { bootstrap } = require('../_bootstrap.cjs');
bootstrap('/tmp/starclass-property-finance');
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

const insOrder = db.prepare(`
  INSERT INTO orders (id, order_no, student_id, student_name, order_type, items,
    total_amount, discount_amount, payable_amount, refunded_amount, status,
    paid_at, last_refunded_at, created_at, updated_at, revenue_excluded)
  VALUES (?, ?, 'stu_prop', '性质学员', 'membership', '[]', ?, 0, ?, ?, ?, ?, ?, ?, ?, 0)
`);

let failed = 0;

function expectedFor(orders, start, end) {
  const gross = orders
    .filter((o) => o.paidAt >= start && o.paidAt <= end)
    .reduce((s, o) => s + o.payable, 0);
  const refunded = orders
    .filter((o) => o.refunded > 0 && o.refundAt >= start && o.refundAt <= end)
    .reduce((s, o) => s + o.refunded, 0);
  return { gross, refunded, net: gross - refunded };
}

function checkRange(seed, label, start, end, orders) {
  const exp = expectedFor(orders, start, end);
  const res = mockRes();
  getHandler(financeRouter, 'get', '/summary')(
    { headers: {}, params: {}, body: {}, userRole: 'admin', openid: 'admin_openid',
      query: { startDate: String(start), endDate: String(end) } },
    res,
  );
  const body = res.body && res.body.data;
  const ok = !!body && body.revenue.gross === exp.gross
    && body.revenue.refunded === exp.refunded
    && body.revenue.net === exp.net
    && body.revenue.net === body.revenue.gross - body.revenue.refunded;

  if (!ok) {
    failed++;
    console.log(`[FAIL] seed=${seed} ${label} expected=${JSON.stringify(exp)}`);
    console.log('  actual:', JSON.stringify(body && body.revenue));
    console.log('  orders:', JSON.stringify(orders));
  } else {
    console.log(`[PASS] seed=${seed} ${label} gross=${exp.gross} refunded=${exp.refunded} net=${exp.net}`);
  }
}

const BASE_SEED = Number(process.env.PROP_SEED) || Math.floor(Math.random() * 1e9);
console.log(`PROP_SEED=${BASE_SEED}（失败时用同名环境变量复现）`);

for (let i = 0; i < 10; i++) {
  const seed = BASE_SEED + i;
  const rand = mulberry32(seed);
  // 每个场景占 60 天窗口，合并区间跨 31 天，确保场景之间不重叠。
  const start = Date.UTC(2020, 0, 1) + i * 60 * 86400000;
  const end = start + 86400000 - 1;
  const prevStart = start - 30 * 86400000;
  const prevEnd = start - 1;
  const orders = [];

  for (let j = 0; j < 30; j++) {
    const payable = randInt(rand, 0, 200000);
    const refunded = randInt(rand, 0, payable);
    const status = payable > 0 && refunded >= payable ? 'refunded' : 'paid';
    // 每 3 单制造跨月：支付在上月，退款在本月
    const crossMonth = j % 3 === 0 && refunded > 0;
    const paidAt = crossMonth ? prevStart + randInt(rand, 0, 29 * 86400000) : start + randInt(rand, 0, 86399999);
    const refundAt = refunded > 0 ? start + randInt(rand, 0, 86399999) : 0;
    const id = `PROP_${seed}_${j}`;
    insOrder.run(id, `PROP_NO_${seed}_${j}`, payable, payable, refunded, status, paidAt, refundAt, paidAt, refundAt || paidAt);
    orders.push({ id, payable, refunded, status, paidAt, refundAt });
  }

  // 1) 合并区间：净额恒等式
  checkRange(seed, '合并区间', prevStart, end, orders);
  // 2) 支付月：只应计入上月支付的 gross，退款为 0
  checkRange(seed, '支付月', prevStart, prevEnd, orders);
  // 3) 退款月：gross 为 0，退款按 last_refunded_at 归集
  checkRange(seed, '退款月', start, end, orders);
}

console.log(`\n财务恒等式/退款归属性质测试：${failed ? failed + ' FAIL' : '30/30 PASS'}`);
process.exit(failed ? 1 : 0);
