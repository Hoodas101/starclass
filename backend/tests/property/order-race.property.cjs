/**
 * 性质测试 006：订单支付/取消交错（P0-3）
 *
 * 不变量：
 *   I-I1 同一订单最多一个资金终态；支付后取消必须走全额退款并回收权益
 *   I-C3 不得出现「订单已取消但卡仍 active」或「钱退了卡还在」
 *
 * 历史缺陷：订单「取消」与「支付」竞态 → 卡与钱双逃逸。
 *
 * 运行：PROP_SEED=20261207 node tests/property/order-race.property.cjs
 */
'use strict';

process.env.DB_PATH = '/tmp/starclass-property-order-race.db';
process.env.NODE_ENV = 'test';
const fs = require('fs');
for (const f of [process.env.DB_PATH, process.env.DB_PATH + '-wal', process.env.DB_PATH + '-shm']) {
  try { fs.rmSync(f); } catch (e) { /* ignore */ }
}

const { bootstrap } = require('../_bootstrap.cjs');
bootstrap('/tmp/starclass-property-order-race');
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
db.exec('DELETE FROM member_cards; DELETE FROM payments; DELETE FROM orders; DELETE FROM membership_cards;');

const insType = db.prepare(`
  INSERT INTO membership_cards (id, name, total_classes, valid_days, billing_mode, price, product_type, points_reward, created_at)
  VALUES (?, ?, 10, 365, 'count', ?, 'membership', 0, ?)
`);
const insOrder = db.prepare(`
  INSERT INTO orders (id, order_no, user_id, student_id, student_name, order_type, items,
    total_amount, discount_amount, payable_amount, refunded_amount, status, created_at, updated_at)
  VALUES (?, ?, 'parent_openid', 'stu_prop', '性质学员', 'membership', ?, ?, 0, ?, 0, 'pending', ?, ?)
`);
const insPayment = db.prepare(`
  INSERT INTO payments (id, order_id, order_no, user_id, amount, channel, status, created_at)
  VALUES (?, ?, ?, 'parent_openid', ?, 'cash', 'pending', ?)
`);

const BASE_SEED = Number(process.env.PROP_SEED) || Math.floor(Math.random() * 1e9);
console.log(`PROP_SEED=${BASE_SEED}`);
const rand = mulberry32(BASE_SEED);
let failed = 0;
let checks = 0;
// 静态守卫：行为测试在单进程内是顺序执行，无法稳定复现「两个请求都读到 pending」的窗口；
// 因此同时锁住实现里的原子认领谓词，移除即变红。
if (!orderSrc.includes("UPDATE orders SET status = 'paid', paid_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'")) {
  failed++; console.log('[FAIL] 支付原子认领谓词缺失');
}
if (!orderSrc.includes("const fresh = db.prepare('SELECT * FROM orders WHERE id = ?').get(id)")) {
  failed++; console.log('[FAIL] 取消路径缺少事务内重读');
}
if (!orderSrc.includes("UPDATE orders SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = ?")) {
  failed++; console.log('[FAIL] 取消路径缺少原子认领谓词');
}
checks += 3;

(async () => {
  for (let i = 0; i < 20; i++) {
    const payable = randInt(rand, 100, 100000);
    const typeId = `RT_${i}`;
    const orderId = `RO_${i}`;
    const orderNo = `RNO_${i}`;
    insType.run(typeId, `竞态卡${i}`, payable, now);
    const items = JSON.stringify([{ itemType: 'membershipCard', itemId: typeId, itemName: `竞态卡${i}`, quantity: 1, unitPrice: payable, totalPrice: payable }]);
    insOrder.run(orderId, orderNo, items, payable, payable, now, now);
    insPayment.run(`RP_${i}`, orderId, orderNo, payable, now);

    const payRes = mockRes();
    const cancelRes = mockRes();
    const payReq = { headers: {}, params: { id: orderId }, body: { channel: 'cash' }, userRole: 'admin', openid: 'admin_openid' };
    const cancelReq = { headers: {}, params: { id: orderId }, body: {}, userRole: 'admin', openid: 'admin_openid' };
    const pay = () => getHandler(ordersRouter, 'post', '/:id/pay')(payReq, payRes);
    const cancel = () => getHandler(ordersRouter, 'post', '/:id/cancel')(cancelReq, cancelRes);
    // 交替覆盖两种交错顺序，避免随机 seed 恰好只走一种
    const order = i % 2 === 0 ? [pay, cancel] : [cancel, pay];
    await Promise.all(order.map((fn) => Promise.resolve().then(fn)));

    const after = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    const card = db.prepare('SELECT * FROM member_cards WHERE order_id = ?').get(orderId);
    const payment = db.prepare('SELECT * FROM payments WHERE order_id = ?').get(orderId);

    const okStatus = after.status === 'cancelled' || after.status === 'refunded';
    const okMoney = after.status === 'cancelled'
      ? Number(after.refunded_amount || 0) === 0 && payment.status === 'pending'
      : Number(after.refunded_amount) === payable && payment.status === 'refunded';
    const okCard = !card || (card.status !== 'active' && card.status !== 'paused'
      && Number(card.remaining_classes) === 0);
    checks += 3;
    if (!okStatus || !okMoney || !okCard) {
      failed++;
      console.log(`[FAIL] i=${i} payable=${payable} final=${after.status}`);
      console.log('  pay:', JSON.stringify(payRes.body), 'cancel:', JSON.stringify(cancelRes.body));
      console.log('  order:', JSON.stringify({ status: after.status, refunded: after.refunded_amount }));
      console.log('  payment:', JSON.stringify({ status: payment.status }));
      console.log('  card:', JSON.stringify(card && { status: card.status, remaining: card.remaining_classes }));
    }
  }
  console.log(`\n订单支付/取消交错性质测试：${failed ? failed + ' FAIL' : `${checks}/${checks} PASS`}`);
  process.exit(failed ? 1 : 0);
})();
