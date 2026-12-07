/**
 * 性质测试 005：微信支付回调金额与终态守卫（P1-A2）
 *
 * 不变量：
 *   I-M4 回调金额必须等于订单应付（分）；缺失/不符 ⇒ 不得置 paid
 *   I-I1 已 refunded / cancelled 的订单，迟到回调不得翻回 paid
 *
 * 历史缺陷：回调不校验金额、可把已退款订单翻回 paid。
 *
 * 运行：PROP_SEED=20261207 node tests/property/wxpay-callback.property.cjs
 */
'use strict';

process.env.DB_PATH = '/tmp/starclass-property-wxpay.db';
process.env.NODE_ENV = 'test';
const fs = require('fs');
for (const f of [process.env.DB_PATH, process.env.DB_PATH + '-wal', process.env.DB_PATH + '-shm']) {
  try { fs.rmSync(f); } catch (e) { /* ignore */ }
}

const { bootstrap } = require('../_bootstrap.cjs');
bootstrap('/tmp/starclass-property-wxpay');
const db = require('../../db');

// 在加载路由前替换支付模块：本测试只验证回调状态机，不依赖真实证书验签。
const payPath = require.resolve('../../utils/wechat-pay');
let nextCallback = null;
require.cache[payPath] = {
  id: payPath,
  filename: payPath,
  loaded: true,
  exports: {
    isWechatPayEnabled: () => true,
    verifyNotify: () => ({ verified: true, data: nextCallback }),
    createPrepayOrder: async () => ({ success: false }),
  },
};

const ordersRoutes = require('../../routes/orders');
ordersRoutes.grantOrderBenefits = () => {}; // 隔离发卡/积分，只测回调状态机
const wxpayRouter = require('../../routes/wxpay');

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
  VALUES (?, ?, 'parent_openid', 'stu_prop', '性质学员', 'membership', '[]', ?, 0, ?, ?, ?, ?, ?, ?, ?)
`);
const insPayment = db.prepare(`
  INSERT INTO payments (id, order_id, order_no, user_id, amount, channel, status, paid_at, created_at)
  VALUES (?, ?, ?, 'parent_openid', ?, 'wechat', ?, ?, ?)
`);

const BASE_SEED = Number(process.env.PROP_SEED) || Math.floor(Math.random() * 1e9);
console.log(`PROP_SEED=${BASE_SEED}`);
const rand = mulberry32(BASE_SEED);
let failed = 0;
let checks = 0;
const statuses = ['pending', 'paid', 'refunded', 'cancelled'];

for (let i = 0; i < 40; i++) {
  const status = statuses[randInt(rand, 0, statuses.length - 1)];
  const payable = randInt(rand, 1, 100000);
  const orderId = `WX_ORD_${i}`;
  const orderNo = `WX_NO_${i}`;
  const paidAt = status === 'pending' ? null : now - 86400000;
  const paymentStatus = status === 'paid' ? 'success' : (status === 'refunded' || status === 'cancelled' ? 'refunded' : 'pending');
  insOrder.run(orderId, orderNo, payable, payable, 0, status, paidAt, 0, now, now);
  insPayment.run(`WX_PAY_${i}`, orderId, orderNo, payable, paymentStatus, paidAt, now);

  const mode = randInt(rand, 0, 2); // 0=正确 1=金额不符 2=缺失
  const callbackTotal = mode === 0 ? payable * 100 : (mode === 1 ? payable * 100 + 1 : undefined);
  nextCallback = {
    resource: {
      out_trade_no: orderNo,
      transaction_id: `TXN_${i}`,
      amount: callbackTotal === undefined ? {} : { total: callbackTotal },
    },
  };

  const res = mockRes();
  getHandler(wxpayRouter, 'post', '/notify')({ headers: {}, params: {}, body: {} }, res);
  const after = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  const pay = db.prepare('SELECT * FROM payments WHERE order_id = ?').get(orderId);

  const exact = mode === 0;
  let ok;
  if (status === 'pending' && exact) {
    ok = res.statusCode === 200 && after.status === 'paid' && after.paid_at > 0 && pay.status === 'success';
  } else if (status === 'pending' && !exact) {
    ok = res.statusCode === 400 && after.status === 'pending' && pay.status === 'pending';
  } else {
    // 非 pending：金额校验可能先返回 400，但无论响应如何，状态与流水都不得被改写。
    ok = after.status === status && pay.status === paymentStatus;
  }
  checks += 3;
  if (!ok) {
    failed++;
    console.log(`[FAIL] i=${i} status=${status} mode=${mode} payable=${payable} http=${res.statusCode}`);
    console.log('  order:', JSON.stringify({ status: after.status, paid_at: after.paid_at, refunded: after.refunded_amount }));
    console.log('  payment:', JSON.stringify({ status: pay.status }));
    console.log('  body:', JSON.stringify(res.body));
  }
}

console.log(`\n微信回调金额/终态性质测试：${failed ? failed + ' FAIL' : `${checks}/${checks} PASS`}`);
process.exit(failed ? 1 : 0);
