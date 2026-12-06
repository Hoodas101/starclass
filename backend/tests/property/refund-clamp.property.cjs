/**
 * 性质测试 003：退款金额上限与因子恒等式
 *
 * 不变量：
 *   I-M4 0 <= amount <= remain，0 <= refundFactor <= 1
 *   I-M4 amount === round(remain × refundFactor)（单卡路径）
 *
 * 覆盖历史缺陷：退费公式可写任意表达式导致退超净收；多卡/折扣/部分退款
 * 组合下金额与因子漂移；无已支付订单仍算出退款额（由 membership 路由测试覆盖）。
 *
 * 运行：PROP_SEED=20261205 node tests/property/refund-clamp.property.cjs
 */
'use strict';

process.env.DB_PATH = '/tmp/starclass-property-refund-clamp.db';
process.env.NODE_ENV = 'test';
const fs = require('fs');
for (const f of [process.env.DB_PATH, process.env.DB_PATH + '-wal', process.env.DB_PATH + '-shm']) {
  try { fs.rmSync(f); } catch (e) { /* ignore */ }
}

const { bootstrap } = require('../_bootstrap.cjs');
bootstrap('/tmp/starclass-property-refund-clamp');
const db = require('../../db');
const { computeRefundSuggestion } = require('../../utils/refund');

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randInt = (rand, min, max) => Math.floor(rand() * (max - min + 1)) + min;

db.pragma('foreign_keys = OFF');
db.exec('DELETE FROM member_cards; DELETE FROM membership_cards; DELETE FROM orders;');
db.pragma('foreign_keys = ON');

db.prepare("INSERT OR IGNORE INTO students (id, name, status, created_at, updated_at) VALUES ('stu_prop', '性质学员', 'active', ?, ?)")
  .run(Date.now(), Date.now());

const upsertSetting = db.prepare(`
  INSERT INTO settings (key, label, value, description, updated_at)
  VALUES ('refund_rules', '退费规则', ?, '', ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
`);
const insType = db.prepare(`
  INSERT INTO membership_cards (id, name, total_classes, valid_days, billing_mode, price, refund_formula, created_at)
  VALUES (?, ?, 100, 365, ?, 100000, ?, ?)
`);
const insCard = db.prepare(`
  INSERT INTO member_cards (id, card_type_id, card_type_name, billing_mode, student_id, student_name,
    total_classes, remaining_classes, used_classes, activated_at, expires_at, status, order_id, created_at, updated_at)
  VALUES (?, ?, ?, ?, 'stu_prop', '性质学员', ?, ?, ?, ?, ?, 'active', ?, ?, ?)
`);
const insOrder = db.prepare(`
  INSERT INTO orders (id, order_no, student_id, student_name, order_type, items,
    total_amount, discount_amount, payable_amount, refunded_amount, status, paid_at, created_at, updated_at)
  VALUES (?, ?, 'stu_prop', '性质学员', 'membership', '[]', ?, 0, ?, ?, 'paid', ?, ?, ?)
`);

const BASE_SEED = Number(process.env.PROP_SEED) || Math.floor(Math.random() * 1e9);
console.log(`PROP_SEED=${BASE_SEED}`);
const rand = mulberry32(BASE_SEED);
const now = Date.now();
let failed = 0;
let checks = 0;

for (let i = 0; i < 60; i++) {
  const payable = randInt(rand, 0, 200000);
  const refunded = randInt(rand, 0, payable);
  const remain = Math.max(0, payable - refunded);
  const mode = rand() < 0.5 ? 'count' : 'time';
  const total = randInt(rand, 0, 80);
  const remaining = mode === 'count' ? randInt(rand, 0, total) : 0;
  const used = mode === 'count' ? total - remaining : 0;
  const activatedAt = now - randInt(rand, 0, 300) * 86400000;
  const expiresAt = activatedAt + randInt(rand, 1, 400) * 86400000;

  const beforeStart = rand() < 0.5 ? 'full' : 'percent';
  const afterStart = rand() < 0.5 ? 'percent' : 'unused';
  const rules = {
    beforeStart,
    beforeStartPercent: randInt(rand, 0, 50),
    afterStart,
    afterStartPercent: randInt(rand, 0, 50),
    needApproval: true,
    processDays: 7,
  };
  upsertSetting.run(JSON.stringify(rules), now);

  const formula = rand() < 0.25 ? 'paid + 999999' : (rand() < 0.25 ? 'remain * 0.5' : '');
  const typeId = `TYPE_${i}`;
  const cardId = `CARD_${i}`;
  const orderId = `ORD_${i}`;
  insType.run(typeId, `卡种${i}`, mode, formula, now);
  insCard.run(cardId, typeId, `卡种${i}`, mode, total, remaining, used, activatedAt, expiresAt, orderId, now, now);
  insOrder.run(orderId, `NO_${i}`, payable, payable, refunded, now - 86400000, now, now);

  const order = { id: orderId, payable_amount: payable, refunded_amount: refunded };
  const s = computeRefundSuggestion(order, { cardId });

  const okAmount = Number.isFinite(s.amount) && s.amount >= 0 && s.amount <= remain;
  const okFactor = Number.isFinite(s.refundFactor) && s.refundFactor >= 0 && s.refundFactor <= 1;
  const okIdentity = s.amount === Math.round(remain * s.refundFactor);
  checks += 3;
  if (!okAmount || !okFactor || !okIdentity) {
    failed++;
    console.log(`[FAIL] i=${i} payable=${payable} refunded=${refunded} remain=${remain} mode=${mode} formula=${formula || '-'} rules=${JSON.stringify(rules)}`);
    console.log('  actual:', JSON.stringify({ amount: s.amount, factor: s.refundFactor, mode: s.mode, ruleSource: s.ruleSource }));
  }
}

console.log(`\n退款上限/因子恒等式性质测试：${failed ? failed + ' FAIL' : `${checks}/${checks} PASS`}`);
process.exit(failed ? 1 : 0);
