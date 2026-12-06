/**
 * 性质测试 004：退卡资金安全
 *
 * 不变量：
 *   I-M5 无已支付订单 ⇒ refundAmount 恒为 0，不得产生任何资金台账行
 *   I-M4 有已支付订单 ⇒ refundAmount <= payable - 已退；原单累计退款与时间戳同步
 *   I-C2 退卡后卡状态为 refunded，剩余资产清零
 *
 * 历史缺陷：P1-A1 无收款卡退卡凭空产生现金退款；部分退款终态/时间戳漏写。
 *
 * 运行：PROP_SEED=20261205 node tests/property/membership-refund.property.cjs
 */
'use strict';

process.env.DB_PATH = '/tmp/starclass-property-membership-refund.db';
process.env.NODE_ENV = 'test';
const fs = require('fs');
for (const f of [process.env.DB_PATH, process.env.DB_PATH + '-wal', process.env.DB_PATH + '-shm']) {
  try { fs.rmSync(f); } catch (e) { /* ignore */ }
}

const { bootstrap } = require('../_bootstrap.cjs');
bootstrap('/tmp/starclass-property-membership-refund');
const db = require('../../db');
const membershipRouter = require('../../routes/membership');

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

const insType = db.prepare(`
  INSERT INTO membership_cards (id, name, total_classes, valid_days, billing_mode, price, refundable, created_at)
  VALUES (?, ?, 100, 365, ?, 100000, 1, ?)
`);
const insCard = db.prepare(`
  INSERT INTO member_cards (id, card_type_id, card_type_name, billing_mode, student_id, student_name,
    total_classes, remaining_classes, used_classes, activated_at, expires_at, status, order_id, created_at, updated_at)
  VALUES (?, ?, ?, ?, 'stu_prop', '性质学员', ?, ?, ?, ?, ?, 'active', ?, ?, ?)
`);
const insOrder = db.prepare(`
  INSERT INTO orders (id, order_no, student_id, student_name, order_type, items,
    total_amount, discount_amount, payable_amount, refunded_amount, status, paid_at, last_refunded_at, created_at, updated_at)
  VALUES (?, ?, 'stu_prop', '性质学员', 'membership', ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
`);

const BASE_SEED = Number(process.env.PROP_SEED) || Math.floor(Math.random() * 1e9);
console.log(`PROP_SEED=${BASE_SEED}`);
const rand = mulberry32(BASE_SEED);
let failed = 0;
let checks = 0;
let paidPositive = 0;

for (let i = 0; i < 30; i++) {
  const state = ['none', 'pending', 'paid', 'refunded'][randInt(rand, 0, 3)];
  const mode = rand() < 0.5 ? 'count' : 'time';
  const total = randInt(rand, 1, 60);
  const remaining = randInt(rand, 0, total);
  const used = total - remaining;
  const payable = randInt(rand, 1, 200000);
  const refundedBefore = state === 'paid' ? randInt(rand, 0, Math.max(0, payable - 1)) : 0;
  const typeId = `TYPE_${i}`;
  const cardId = `CARD_${i}`;
  const orderId = state === 'none' ? '' : `ORD_${i}`;

  insType.run(typeId, `卡种${i}`, mode, now);
  if (orderId) {
    const items = JSON.stringify([{ itemId: typeId, itemName: `卡种${i}`, quantity: 1, unitPrice: payable, totalPrice: payable }]);
    const status = state === 'pending' ? 'pending' : (state === 'refunded' ? 'refunded' : 'paid');
    insOrder.run(orderId, `NO_${i}`, items, payable, payable, refundedBefore, status, now - 86400000, 0, now, now);
  }
  insCard.run(cardId, typeId, `卡种${i}`, mode, total, remaining, used,
    now - 86400000, now + 86400000, orderId, now, now);

  const res = mockRes();
  getHandler(membershipRouter, 'post', '/refund')(
    { headers: {}, params: {}, body: { cardId, studentId: 'stu_prop', reason: 'property' },
      userRole: 'admin', openid: 'admin_openid' },
    res,
  );
  const data = res.body && res.body.data;
  const afterCall = Date.now();
  const card = db.prepare('SELECT * FROM member_cards WHERE id = ?').get(cardId);
  const order = orderId ? db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) : null;
  const carrier = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE order_type = 'refund_standalone' AND items LIKE ?").get(`%${cardId}%`).n;
  const refundRows = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE order_type = 'refund' AND items LIKE ?").get(`%${cardId}%`).n;

  const hasPaid = state === 'paid';
  const remainRoom = hasPaid ? Math.max(0, payable - refundedBefore) : 0;
  const okResp = !!data && Number.isFinite(data.refundAmount);
  // 无已支付订单时接口不返回 noPaidOrder 字段，只返回 orderId=null + 明确文案；
  // 以「零退款 + 无 RFND 台账行」作为行为断言，不依赖未承诺的字段。
  const okAmount = hasPaid
    ? data.refundAmount >= 0 && data.refundAmount <= remainRoom
    : data.refundAmount === 0 && data.orderId === null;
  // 无已支付订单：既不能有载体单，也不能有 RFND 台账行；有已支付订单：不应产生独立载体单。
  const okCarrier = hasPaid ? carrier === 0 : (carrier === 0 && refundRows === 0);
  const okCard = card && card.status === 'refunded'
    && (mode === 'count' ? card.remaining_classes === 0 : card.expires_at <= afterCall);
  const okOrder = !hasPaid || (order
    && order.refunded_amount === Math.min(payable, refundedBefore + data.refundAmount)
    && (data.refundAmount === 0 || order.last_refunded_at > 0));

  if (hasPaid && data.refundAmount > 0) paidPositive++;
  checks += 5;
  if (!okResp || !okAmount || !okCarrier || !okCard || !okOrder) {
    failed++;
    console.log(`[FAIL] i=${i} state=${state} mode=${mode} payable=${payable} refundedBefore=${refundedBefore}`);
    console.log('  data:', JSON.stringify(data));
    console.log('  card:', JSON.stringify(card && { status: card.status, remaining: card.remaining_classes, expires: card.expires_at }));
    console.log('  order:', JSON.stringify(order && { payable: order.payable_amount, refunded: order.refunded_amount, last: order.last_refunded_at, status: order.status }));
    console.log('  carrier:', carrier);
  }
}

if (paidPositive === 0) {
  failed++;
  console.log('[FAIL] 30 个 paid 场景均未产生正退款，测试可能假绿');
}
console.log(`\n退卡资金安全性质测试：${failed ? failed + ' FAIL' : `${checks}/${checks} PASS`}（paid 正退款 ${paidPositive} 例）`);
process.exit(failed ? 1 : 0);
