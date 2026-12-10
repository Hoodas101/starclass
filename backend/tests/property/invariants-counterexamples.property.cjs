/**
 * 性质测试 008：跨时区 / 销售守恒 / 排期终态 / 多孩改号 / 过期卡暂停与批量聚合等价
 *
 * 覆盖 5 个经反例证实的隐式不变量与 2 个性能优化等价性：
 *   1. I-T1 跨时区不变性（TZ=America/Los_Angeles vs TZ=Asia/Shanghai）
 *   2. I-M7 销售排名守恒（export?type=sales 含纯退款销售 + salesRankingBatch 过滤 0 活动历史销售）
 *   3. 排期取消终态不可逆（PUT 不可复活 cancelled 排期 + 双重 DELETE 原子拦截）
 *   4. I-I2 多孩家庭改号不劫持兄弟姐妹家长账号
 *   5. I-C4 已过期会员卡不可暂停复活
 *   6. 性能优化等价性：batchCoachStats === 逐教练口径；批量化 GET /api/students 保留全部字段与 6 种 mem_status
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

process.env.DB_PATH = '/tmp/starclass-property-invariants-ce.db';
process.env.NODE_ENV = 'test';
for (const f of [process.env.DB_PATH, process.env.DB_PATH + '-wal', process.env.DB_PATH + '-shm']) {
  try { fs.rmSync(f); } catch (e) { /* ignore */ }
}

const { bootstrap } = require('../_bootstrap.cjs');
bootstrap('/tmp/starclass-property-invariants-ce');
const db = require('../../db');
const { formatDate, shanghaiNowParts, monthStartMs } = require('../../utils');
const adminRouter = require('../../routes/admin');
const financeRouter = require('../../routes/finance');
const schedulesRouter = require('../../routes/schedules');
const studentsRouter = require('../../routes/students');
const membershipRouter = require('../../routes/membership');
const growthRouter = require('../../routes/growth');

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

function callRoute(router, method, routePath, { query = {}, params = {}, body = {}, userRole = 'admin', openid = 'admin_openid' } = {}) {
  const res = mockRes();
  getHandler(router, method, routePath)({ headers: {}, query, params, body, userRole, openid }, res);
  return res;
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

const BASE_SEED = Number(process.env.PROP_SEED) || Math.floor(Math.random() * 1e9);
console.log(`PROP_SEED=${BASE_SEED}`);
const rand = mulberry32(BASE_SEED);

let passed = 0;
let failed = 0;
function check(name, ok, detail) {
  if (ok) {
    passed++;
    console.log(`[PASS] ${name}`);
  } else {
    failed++;
    console.log(`[FAIL] ${name}`, detail ? JSON.stringify(detail) : '');
  }
}

// 确保存在 admin 用户（部分接口如 GET /api/students 会通过 getReqUser 查库）
db.prepare(`
  INSERT OR IGNORE INTO users (id, openid, phone, nickname, avatar, role, status, created_at, updated_at)
  VALUES ('u_prop_admin', 'admin_openid', '13800009999', '测试管理员', '', 'admin', 'active', ?, ?)
`).run(Date.now(), Date.now());

// ============================================================================
// 1. I-T1 跨时区不变性（America/Los_Angeles vs Asia/Shanghai 子进程实测）
// ============================================================================
{
  const probeScript = `
    process.env.NODE_ENV = 'test';
    const { bootstrap } = require(${JSON.stringify(path.join(__dirname, '../_bootstrap.cjs'))});
    bootstrap('starclass-property-tz-' + process.env.TZ_TAG);
    const db = require(${JSON.stringify(path.join(__dirname, '../../db'))});
    db.pragma('foreign_keys = OFF');
    db.exec('DELETE FROM orders;');
    db.pragma('foreign_keys = ON');
    const paidAt = Date.parse('2026-06-15T01:30:00+08:00');
    const refAt = Date.parse('2026-06-15T02:15:00+08:00');
    db.prepare(\`
      INSERT INTO orders (id, order_no, student_id, student_name, order_type, items,
        total_amount, discount_amount, payable_amount, refunded_amount, status, salesperson,
        paid_at, last_refunded_at, created_at, updated_at, revenue_excluded)
      VALUES ('TZ_ORD_1', 'TZ_NO_1', 'stu_tz', '时区学员', 'membership', '[]', 2000, 0, 2000, 500, 'paid', '张销售', ?, ?, ?, ?, 0)
    \`).run(paidAt, refAt, paidAt, refAt);
    const leadAt = Date.parse('2026-06-15T00:30:00+08:00');
    db.exec('DELETE FROM leads;');
    db.prepare(\`
      INSERT INTO leads (id, name, phone, source, stage, status, created_at, updated_at)
      VALUES ('TZ_LEAD_1', '时区线索', '13800001234', 'natural', 'new', 'active', ?, ?)
    \`).run(leadAt, leadAt);
    const utils = require(${JSON.stringify(path.join(__dirname, '../../utils'))});
    const financeRouter = require(${JSON.stringify(path.join(__dirname, '../../routes/finance'))});
    const adminRouter = require(${JSON.stringify(path.join(__dirname, '../../routes/admin'))});
    const growthRouter = require(${JSON.stringify(path.join(__dirname, '../../routes/growth'))});
    const ordersRouter = require(${JSON.stringify(path.join(__dirname, '../../routes/orders'))});
    function call(router, m, p, query) {
      let body = null;
      for (const l of router.stack) {
        if (l.route && l.route.path === p && l.route.methods[m]) {
          l.route.stack[l.route.stack.length - 1].handle(
            { headers: {}, query, params: {}, body: {}, userRole: 'admin', openid: 'admin_openid' },
            { status() { return this; }, json(v) { body = v; return this; } }
          );
        }
      }
      return body && body.data;
    }
    const ts = Date.parse('2026-06-15T01:30:00+08:00');
    const out = {
      fmt: utils.formatDate(ts),
      bounds: {
        ds: utils.dayStartMs('2026-06-15'),
        de: utils.dayEndMs('2026-06-15'),
        dei: utils.dayEndInclusiveMs('2026-06-15'),
        ms: utils.monthStartMs('2026-06'),
        nms: utils.nextMonthStartMs('2026-06'),
        ys: utils.yearStartMs('2026'),
        nys: utils.nextYearStartMs('2026'),
      },
      summary: call(financeRouter, 'get', '/summary', { startDate: '2026-06-15', endDate: '2026-06-15' }).revenue,
      exportSales: call(adminRouter, 'get', '/export', { type: 'sales', startDate: '2026-06-15', endDate: '2026-06-15' }).data.revenue,
      dashDate: call(adminRouter, 'get', '/dashboard', {}).today.date,
      leadsCount: call(growthRouter, 'get', '/leads', { startDate: '2026-06-15', endDate: '2026-06-15' }).total,
      ordersTotal: call(ordersRouter, 'get', '/', { startDate: '2026-06-15', endDate: '2026-06-15' }).total,
    };
    process.stdout.write(JSON.stringify(out));
  `;
  const rSh = spawnSync(process.execPath, ['-e', probeScript], {
    env: { ...process.env, TZ: 'Asia/Shanghai', TZ_TAG: 'sh' },
    encoding: 'utf8',
  });
  const rLa = spawnSync(process.execPath, ['-e', probeScript], {
    env: { ...process.env, TZ: 'America/Los_Angeles', TZ_TAG: 'la' },
    encoding: 'utf8',
  });
  const rUtc = spawnSync(process.execPath, ['-e', probeScript], {
    env: { ...process.env, TZ: 'UTC', TZ_TAG: 'utc' },
    encoding: 'utf8',
  });
  let shOut = null;
  let laOut = null;
  let utcOut = null;
  try {
    shOut = JSON.parse(rSh.stdout.trim().split('\n').pop());
    laOut = JSON.parse(rLa.stdout.trim().split('\n').pop());
    utcOut = JSON.parse(rUtc.stdout.trim().split('\n').pop());
  } catch (e) { /* handled below */ }
  const tzOk = rSh.status === 0 && rLa.status === 0 && rUtc.status === 0
    && shOut && laOut && utcOut
    && shOut.fmt === '2026-06-15'
    && shOut.summary.gross === 2000 && shOut.summary.net === 1500
    && shOut.leadsCount === 1 && shOut.ordersTotal === 1
    && JSON.stringify(shOut) === JSON.stringify(laOut)
    && JSON.stringify(shOut) === JSON.stringify(utcOut);
  check('I-T1 跨时区不变性（Asia/Shanghai === America/Los_Angeles === UTC，含 utils/finance/admin/growth/orders）', tzOk, {
    shStatus: rSh.status, laStatus: rLa.status, utcStatus: rUtc.status, shOut, laOut, utcOut,
  });
}

// ============================================================================
// 2. I-M7 销售排名守恒（export?type=sales 含纯退款销售 + salesRankingBatch 过滤 0 活动）
// ============================================================================
{
  db.pragma('foreign_keys = OFF');
  db.exec('DELETE FROM orders;');
  db.pragma('foreign_keys = ON');
  const insOrd = db.prepare(`
    INSERT INTO orders (id, order_no, student_id, student_name, order_type, items,
      total_amount, discount_amount, payable_amount, refunded_amount, status, salesperson,
      paid_at, last_refunded_at, created_at, updated_at, revenue_excluded)
    VALUES (?, ?, 'stu_m7', '守恒学员', 'membership', '[]', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);
  const mayTs = Date.parse('2026-05-10T10:00:00+08:00');
  const junTs = Date.parse('2026-06-10T10:00:00+08:00');
  // 12 位历史销售仅在 2026-05 有成交，2026-06 为 0 活动
  for (let i = 0; i < 12; i++) {
    insOrd.run(`M7_HIST_${i}`, `M7_HIST_NO_${i}`, 1000, 1000, 0, 'paid', `历史销售${i}`, mayTs, 0, mayTs, mayTs);
  }
  // 3 位纯退款销售：5 月成交，6 月发生退款
  let expectedJunRef = 0;
  for (let i = 0; i < 3; i++) {
    const amt = randInt(rand, 200, 1500);
    expectedJunRef += amt;
    insOrd.run(`M7_REF_${i}`, `M7_REF_NO_${i}`, amt, amt, amt, 'refunded', `纯退销售${i}`, mayTs, junTs, mayTs, junTs);
  }
  // 4 位 6 月新成交销售（含未分配空串）
  const activeNames = ['本月销售A', '本月销售B', '', null];
  let expectedJunInc = 0;
  for (let i = 0; i < 12; i++) {
    const amt = randInt(rand, 100, 3000);
    const ref = randInt(rand, 0, Math.floor(amt / 2));
    expectedJunInc += amt;
    expectedJunRef += ref;
    const sp = activeNames[randInt(rand, 0, activeNames.length - 1)];
    insOrd.run(`M7_ACT_${i}`, `M7_ACT_NO_${i}`, amt, amt, ref, 'paid', sp, junTs, ref > 0 ? junTs : 0, junTs, junTs);
  }

  const expRes = callRoute(adminRouter, 'get', '/export', {
    query: { type: 'sales', startDate: '2026-06-01', endDate: '2026-06-30' },
  });
  const expData = expRes.body && expRes.body.data && expRes.body.data.data;
  const rankSum = expData ? expData.ranking.reduce((s, r) => s + r.amount, 0) : NaN;
  const hasRefundOnly = expData && expData.ranking.some((r) => r.salesperson === '纯退销售0' && r.amount < 0);
  const expOk = !!expData
    && expData.revenue.amount === expectedJunInc - expectedJunRef
    && rankSum === expData.revenue.amount
    && hasRefundOnly;
  check('I-M7 export?type=sales 含纯退款销售且 Σranking === revenue.amount', expOk, {
    expectedNet: expectedJunInc - expectedJunRef,
    actualRev: expData && expData.revenue.amount,
    rankSum,
    hasRefundOnly,
  });

  // 同时验证看板 salesRankingBatch 不会让 12 位历史 0 活动销售挤占本月 Top10
  const curTs = Date.now();
  insOrd.run('M7_CUR_1', 'M7_CUR_NO_1', 500, 500, 0, 'paid', '当月活跃销售', curTs, 0, curTs, curTs);
  const dashRes = callRoute(adminRouter, 'get', '/dashboard', {});
  const monthRanking = (dashRes.body && dashRes.body.data && dashRes.body.data.sales && dashRes.body.data.sales.monthRanking) || [];
  const noZeroHistory = monthRanking.every((r) => !r.salesperson.startsWith('历史销售'))
    && monthRanking.some((r) => r.salesperson === '当月活跃销售' && r.amount === 500);
  check('I-M7 dashboard salesRankingBatch 过滤 0 活动历史销售', noZeroHistory, { monthRanking });
}

// ============================================================================
// 3. 排期取消终态不可逆 + 双重 DELETE 原子拦截
// ============================================================================
{
  const tNow = Date.now();
  const schId = 'sch_prop_term_1';
  db.prepare(`
    INSERT INTO courses (id, name, category, duration, consume_classes, color, is_active, archived, created_at)
    VALUES ('course_prop_term', '终态测试课', '常规', 60, 1, '#FF6B35', 1, 0, ?)
  `).run(tNow);
  db.prepare(`
    INSERT INTO schedules (id, course_id, course_name, teacher_id, teacher_name, classroom_id, classroom_name,
      date, start_time, end_time, max_students, enrolled_count, status, created_at, updated_at)
    VALUES (?, 'course_prop_term', '终态测试课', '', '', '', '', '2026-12-20', '10:00', '11:00', 10, 0, 'scheduled', ?, ?)
  `).run(schId, tNow, tNow);

  const del1 = callRoute(schedulesRouter, 'delete', '/:id', { params: { id: schId } });
  const del2 = callRoute(schedulesRouter, 'delete', '/:id', { params: { id: schId } });
  const putResurrect = callRoute(schedulesRouter, 'put', '/:id', {
    params: { id: schId },
    body: { status: 'scheduled', remark: '尝试复活' },
  });
  const afterRow = db.prepare('SELECT status, remark FROM schedules WHERE id = ?').get(schId);
  const termOk = del1.body.code === 0
    && del2.body.code !== 0 && /已取消/.test(del2.body.message)
    && putResurrect.body.code !== 0 && /已取消/.test(putResurrect.body.message)
    && afterRow && afterRow.status === 'cancelled';
  check('排期取消终态不可通过 PUT 复活且双重 DELETE 被拒绝', termOk, {
    del1: del1.body, del2: del2.body, putResurrect: putResurrect.body, afterRow,
  });
}

// ============================================================================
// 4. I-I2 多孩家庭改号不劫持兄弟姐妹家长账号
// ============================================================================
{
  const tNow = Date.now();
  const oldPhone = '13900139001';
  const newPhone = '13900139002';
  const oldOpenid = `phone_${oldPhone}`;
  db.prepare(`
    INSERT INTO users (id, openid, phone, nickname, avatar, role, status, created_at, updated_at)
    VALUES ('u_sib_parent', ?, ?, '多孩妈妈', '', 'parent', 'active', ?, ?)
  `).run(oldOpenid, oldPhone, tNow, tNow);
  db.prepare(`
    INSERT INTO students (id, name, gender, status, archived, member_no, created_at, updated_at)
    VALUES ('stu_sib_a', '大宝', '男', 'active', 0, 'NO-9001', ?, ?),
           ('stu_sib_b', '二宝', '女', 'active', 0, 'NO-9002', ?, ?)
  `).run(tNow, tNow, tNow, tNow);
  db.prepare(`
    INSERT INTO parent_bindings (student_id, student_name, parent_name, parent_openid, parent_phone, relation, is_main, created_at)
    VALUES ('stu_sib_a', '大宝', '多孩妈妈', ?, ?, '家长', 1, ?),
           ('stu_sib_b', '二宝', '多孩妈妈', ?, ?, '家长', 1, ?)
  `).run(oldOpenid, oldPhone, tNow, oldOpenid, oldPhone, tNow);

  const updRes = callRoute(studentsRouter, 'put', '/:id', {
    params: { id: 'stu_sib_a' },
    body: { parentPhone: newPhone, parentName: '大宝新号' },
  });
  const oldUser = db.prepare('SELECT id, phone, openid FROM users WHERE phone = ?').get(oldPhone);
  const newUser = db.prepare('SELECT id, phone, openid FROM users WHERE phone = ?').get(newPhone);
  const bindA = db.prepare('SELECT parent_phone, parent_openid FROM parent_bindings WHERE student_id = ?').get('stu_sib_a');
  const bindB = db.prepare('SELECT parent_phone, parent_openid FROM parent_bindings WHERE student_id = ?').get('stu_sib_b');
  const sibOk = updRes.body.code === 0
    && oldUser && oldUser.openid === oldOpenid
    && newUser && newUser.openid === `phone_${newPhone}`
    && bindA && bindA.parent_phone === newPhone && bindA.parent_openid === `phone_${newPhone}`
    && bindB && bindB.parent_phone === oldPhone && bindB.parent_openid === oldOpenid;
  check('I-I2 多孩家庭改大宝手机号不劫持二宝家长账号与绑定', sibOk, {
    updRes: updRes.body, oldUser, newUser, bindA, bindB,
  });
}

// ============================================================================
// 5. I-C4 已过期会员卡不可通过暂停复活
// ============================================================================
{
  const tNow = Date.now();
  const expCardId = 'mc_prop_expired';
  const okCardId = 'mc_prop_active';
  db.prepare(`
    INSERT INTO member_cards (id, card_type_id, card_type_name, billing_mode, student_id, student_name,
      total_classes, remaining_classes, used_classes, activated_at, expires_at, status, order_id, created_at, updated_at)
    VALUES (?, 'ct_prop', '过期月卡', 'time', 'stu_sib_a', '大宝', 0, 0, 0, ?, ?, 'active', '', ?, ?),
           (?, 'ct_prop', '有效月卡', 'time', 'stu_sib_a', '大宝', 0, 0, 0, ?, ?, 'active', '', ?, ?)
  `).run(
    expCardId, tNow - 40 * 86400000, tNow - 86400000, tNow, tNow,
    okCardId, tNow - 5 * 86400000, tNow + 25 * 86400000, tNow, tNow
  );
  const pauseExp = callRoute(membershipRouter, 'post', '/pause', { body: { cardId: expCardId, reason: '想复活' } });
  const pauseOk = callRoute(membershipRouter, 'post', '/pause', { body: { cardId: okCardId, reason: '正常请假暂停' } });
  const expRow = db.prepare('SELECT status FROM member_cards WHERE id = ?').get(expCardId);
  const okRow = db.prepare('SELECT status FROM member_cards WHERE id = ?').get(okCardId);
  const cardOk = pauseExp.body.code !== 0 && /已过期/.test(pauseExp.body.message)
    && expRow.status === 'active'
    && pauseOk.body.code === 0 && okRow.status === 'paused';
  check('I-C4 已过期会员卡禁止暂停复活，有效卡正常暂停', cardOk, {
    pauseExp: pauseExp.body, expRow, pauseOk: pauseOk.body, okRow,
  });
}

// ============================================================================
// 6A. 性能优化等价性：batchCoachStats === 逐教练口径
// ============================================================================
{
  db.pragma('foreign_keys = OFF');
  db.exec('DELETE FROM attendances; DELETE FROM schedules; DELETE FROM teachers;');
  db.pragma('foreign_keys = ON');
  const tNow = Date.now();
  const today = formatDate(tNow);
  const futureDate = formatDate(tNow + 10 * 86400000);
  const pastDate = formatDate(tNow - 3 * 86400000);

  for (let i = 1; i <= 4; i++) {
    db.prepare(`
      INSERT INTO teachers (id, name, phone, status, class_fee, created_at)
      VALUES (?, ?, ?, 'active', 100, ?)
    `).run(`tch_p_${i}`, `教练${i}`, `1370000000${i}`, tNow);
  }
  // 教练1：今日有考勤(present+late+absent)、过去有考勤、未来无考勤、已取消有考勤
  const insSch = db.prepare(`
    INSERT INTO schedules (id, course_id, course_name, teacher_id, teacher_name, classroom_id, classroom_name,
      date, start_time, end_time, max_students, status, created_at, updated_at)
    VALUES (?, 'course_prop_term', '测试课', ?, ?, '', '', ?, '09:00', '10:00', 10, ?, ?, ?)
  `);
  const insAtt = db.prepare(`
    INSERT INTO attendances (id, schedule_id, student_id, date, status, checkin_time, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  db.prepare(`
    INSERT OR IGNORE INTO students (id, name, gender, status, archived, member_no, created_at, updated_at)
    VALUES ('stu_x', '缺席宝', '男', 'active', 0, 'NO-9003', ?, ?)
  `).run(tNow, tNow);
  insSch.run('s_t1_today', 'tch_p_1', '教练1', today, 'scheduled', tNow, tNow);
  insAtt.run('a_1', 's_t1_today', 'stu_sib_a', today, 'present', tNow, tNow);
  insAtt.run('a_2', 's_t1_today', 'stu_sib_b', today, 'late', tNow, tNow);
  insAtt.run('a_3', 's_t1_today', 'stu_x', today, 'absent', tNow, tNow);
  insSch.run('s_t1_past', 'tch_p_1', '教练1', pastDate, 'scheduled', tNow, tNow);
  insAtt.run('a_4', 's_t1_past', 'stu_sib_a', pastDate, 'present', tNow - 3 * 86400000, tNow);
  insSch.run('s_t1_future', 'tch_p_1', '教练1', futureDate, 'scheduled', tNow, tNow);
  insSch.run('s_t1_cancel', 'tch_p_1', '教练1', today, 'cancelled', tNow, tNow);
  insAtt.run('a_5', 's_t1_cancel', 'stu_sib_a', today, 'present', tNow, tNow);

  // 教练2：今日排课但无考勤（scheduledClasses=1, classes=0）
  insSch.run('s_t2_noatt', 'tch_p_2', '教练2', today, 'scheduled', tNow, tNow);
  // 教练3：无任何排课（全 0）

  const statsRes = callRoute(schedulesRouter, 'get', '/admin/coach-stats', {});
  const statsList = (statsRes.body && statsRes.body.data && statsRes.body.data.list) || [];
  const t1 = statsList.find((x) => x.teacherId === 'tch_p_1');
  const t2 = statsList.find((x) => x.teacherId === 'tch_p_2');
  const t3 = statsList.find((x) => x.teacherId === 'tch_p_3');
  const coachOk = !!t1 && !!t2 && !!t3
    && t1.today.scheduledClasses === 1 && t1.today.classes === 1 && t1.today.students === 2
    && t1.total.scheduledClasses === 2 && t1.total.classes === 2 && t1.total.students === 3
    && t2.today.scheduledClasses === 1 && t2.today.classes === 0 && t2.today.students === 0
    && t3.total.scheduledClasses === 0 && t3.total.classes === 0 && t3.total.students === 0;
  check('性能优化等价性：batchCoachStats 与逐教练计薪/排课/人次口径完全一致', coachOk, { t1, t2, t3 });
}

// ============================================================================
// 6B. 性能优化等价性：批量化 GET /api/students 保留全部聚合字段与 6 种 mem_status
// ============================================================================
{
  db.pragma('foreign_keys = OFF');
  db.exec('DELETE FROM attendances; DELETE FROM enrollments; DELETE FROM member_cards; DELETE FROM orders; DELETE FROM parent_bindings; DELETE FROM students;');
  db.pragma('foreign_keys = ON');
  const tNow = Date.now();
  const today = formatDate(tNow);
  const oldDate = formatDate(tNow - 90 * 86400000);

  const insStu = db.prepare(`
    INSERT INTO students (id, name, gender, status, archived, member_no, created_at, updated_at)
    VALUES (?, ?, '男', 'active', 0, ?, ?, ?)
  `);
  const insCard = db.prepare(`
    INSERT INTO member_cards (id, card_type_id, card_type_name, billing_mode, student_id, student_name,
      total_classes, remaining_classes, used_classes, activated_at, expires_at, status, order_id, created_at, updated_at)
    VALUES (?, 'ct_1', ?, ?, ?, ?, 10, ?, 0, ?, ?, ?, '', ?, ?)
  `);

  // 确保引用的课程、排期与卡种满足外键约束
  db.prepare(`INSERT OR IGNORE INTO courses (id, name, category, duration, consume_classes, color, is_active, archived, created_at) VALUES ('c1', '篮球进阶班', '常规', 60, 1, '#FF6B35', 1, 0, ?)`).run(tNow);
  db.prepare(`INSERT OR IGNORE INTO schedules (id, course_id, course_name, teacher_id, teacher_name, classroom_id, classroom_name, date, start_time, end_time, max_students, status, created_at, updated_at) VALUES ('sch_1', 'c1', '篮球进阶班', '', '', '', '', ?, '10:00', '11:00', 10, 'scheduled', ?, ?)`).run(today, tNow, tNow);
  db.prepare(`INSERT OR IGNORE INTO membership_cards (id, name, total_classes, valid_days, billing_mode, price, is_active, created_at) VALUES ('ct_1', '测试卡', 10, 30, 'count', 1000, 1, ?)`).run(tNow);

  // 6 位学员对应 6 种 mem_status
  insStu.run('st_active', '活跃宝', 'NO-0001', tNow - 6000, tNow);
  insCard.run('c_act_1', '10次卡', 'count', 'st_active', '活跃宝', 8, tNow - 1000, tNow + 30 * 86400000, 'active', tNow, tNow);
  insCard.run('c_act_2', '月卡', 'time', 'st_active', '活跃宝', 0, tNow - 500, tNow + 60 * 86400000, 'active', tNow, tNow);
  db.prepare(`
    INSERT INTO orders (id, order_no, student_id, student_name, order_type, items, total_amount, discount_amount, payable_amount, refunded_amount, status, paid_at, created_at, updated_at)
    VALUES ('o_st_1', 'ONO_1', 'st_active', '活跃宝', 'membership', '[]', 1200, 0, 1200, 0, 'paid', ?, ?, ?)
  `).run(tNow - 2000, tNow, tNow);
  db.prepare(`
    INSERT INTO enrollments (id, student_id, student_name, course_id, course_name, schedule_id, status, enrolled_at, created_at, updated_at)
    VALUES ('enr_st_1', 'st_active', '活跃宝', 'c1', '篮球进阶班', 'sch_1', 'active', ?, ?, ?)
  `).run(tNow, tNow, tNow);
  db.prepare(`
    INSERT INTO parent_bindings (student_id, student_name, parent_name, parent_openid, parent_phone, relation, is_main, created_at)
    VALUES ('st_active', '活跃宝', '活跃家长', 'phone_13600000001', '13600000001', '家长', 1, ?)
  `).run(tNow);
  db.prepare(`
    INSERT INTO attendances (id, schedule_id, student_id, date, status, checkin_time, created_at)
    VALUES ('att_st_1', 'sch_1', 'st_active', ?, 'present', ?, ?)
  `).run(today, tNow - 100, tNow);

  insStu.run('st_paused', '暂停宝', 'NO-0002', tNow - 5000, tNow);
  insCard.run('c_pau', '暂停卡', 'time', 'st_paused', '暂停宝', 0, tNow - 1000, tNow + 10 * 86400000, 'paused', tNow, tNow);

  insStu.run('st_refunded', '退卡宝', 'NO-0003', tNow - 4000, tNow);
  insCard.run('c_ref', '已退卡', 'time', 'st_refunded', '退卡宝', 0, tNow - 1000, tNow - 100, 'refunded', tNow, tNow);

  insStu.run('st_churn', '流失宝', 'NO-0004', tNow - 3000, tNow);
  insCard.run('c_chu', '过期卡', 'time', 'st_churn', '流失宝', 0, tNow - 100 * 86400000, tNow - 50 * 86400000, 'active', tNow, tNow);
  db.prepare(`
    INSERT INTO attendances (id, schedule_id, student_id, date, status, checkin_time, created_at)
    VALUES ('att_st_chu', 'sch_1', 'st_churn', ?, 'present', ?, ?)
  `).run(oldDate, tNow - 90 * 86400000, tNow);

  insStu.run('st_grad', '结业宝', 'NO-0005', tNow - 2000, tNow);
  insCard.run('c_gra', '刚过期卡', 'time', 'st_grad', '结业宝', 0, tNow - 40 * 86400000, tNow - 86400000, 'active', tNow, tNow);
  db.prepare(`
    INSERT INTO attendances (id, schedule_id, student_id, date, status, checkin_time, created_at)
    VALUES ('att_st_gra', 'sch_1', 'st_grad', ?, 'present', ?, ?)
  `).run(today, tNow - 200, tNow);

  insStu.run('st_none', '无卡宝', 'NO-0006', tNow - 1000, tNow);

  const listRes = callRoute(studentsRouter, 'get', '/', { query: { page: '1', pageSize: '20' } });
  const rows = (listRes.body && listRes.body.data && listRes.body.data.list) || [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const sa = byId.get('st_active');
  const stuOk = rows.length === 6
    && sa && sa.mem_status === 'active' && sa.remaining_classes === 8 && sa.time_card_count === 1
    && sa.card_type_name === '月卡' && sa.total_spent === 1200 && sa.purchase_count === 1
    && sa.project === '篮球进阶班' && sa.parent_phone === '13600000001' && sa.parent_name === '活跃家长'
    && sa.last_activity_at === tNow - 100
    && byId.get('st_paused')?.mem_status === 'paused'
    && byId.get('st_refunded')?.mem_status === 'refunded'
    && byId.get('st_churn')?.mem_status === 'churn'
    && byId.get('st_grad')?.mem_status === 'graduated'
    && byId.get('st_none')?.mem_status === 'none';
  check('性能优化等价性：批量化 GET /api/students 全部聚合字段与 6 种 mem_status 完全一致', stuOk, {
    statuses: rows.map((r) => ({ id: r.id, mem_status: r.mem_status, rem: r.remaining_classes, tc: r.time_card_count })),
  });
}

// ============================================================================
// 7. 性能优化等价性：growth.js 单 SQL 漏斗聚合 + 批量跟进查询
// ============================================================================
{
  db.pragma('foreign_keys = OFF');
  db.exec('DELETE FROM leads; DELETE FROM follow_ups;');
  db.pragma('foreign_keys = ON');
  const tNow = Date.now();
  const { y: year, m1: month } = shanghaiNowParts(tNow);
  const curYm = `${year}-${String(month).padStart(2, '0')}`;
  const curMonthTs = monthStartMs(curYm) + 3600 * 1000;
  const prevMonthTs = monthStartMs(curYm) - 5 * 86400000;

  const insLead = db.prepare(`
    INSERT INTO leads (id, name, phone, source, stage, status, next_follow_at, created_at, updated_at)
    VALUES (?, ?, '13800008888', 'natural', ?, ?, ?, ?, ?)
  `);
  insLead.run('fl_1', 'L1', 'new', 'active', tNow - 1000, curMonthTs, curMonthTs);
  insLead.run('fl_2', 'L2', 'contacted', 'active', tNow + 86400000, curMonthTs, curMonthTs);
  insLead.run('fl_3', 'L3', 'trial', 'active', null, curMonthTs, curMonthTs);
  insLead.run('fl_4', 'L4', 'deal', 'converted', null, curMonthTs, curMonthTs);
  insLead.run('fl_5', 'L5', 'lost', 'lost', null, curMonthTs, curMonthTs);
  insLead.run('fl_6', 'L6', 'new', 'invalid', null, curMonthTs, curMonthTs);
  insLead.run('fl_7', 'L7', 'new', 'active', tNow - 5000, prevMonthTs, prevMonthTs);
  insLead.run('fl_8', 'L8', 'deal', 'converted', null, prevMonthTs, prevMonthTs);

  const fRes = callRoute(growthRouter, 'get', '/funnel', {});
  const fd = fRes.body && fRes.body.data;
  const stageMap = Object.fromEntries((fd.stages || []).map((x) => [x.stage, x.count]));
  const mStageMap = Object.fromEntries((fd.monthStages || []).map((x) => [x.stage, x.count]));
  const funnelOk = fd
    && stageMap.new === 2 && stageMap.contacted === 1 && stageMap.trial === 1 && stageMap.deal === 2 && stageMap.lost === 1
    && mStageMap.new === 1 && mStageMap.contacted === 1 && mStageMap.trial === 1 && mStageMap.deal === 1 && mStageMap.lost === 1
    && fd.followUp === 3 && fd.monthLeads === 6;
  check('性能优化等价性：growth GET /funnel 单 SQL 条件聚合与全量/当月口径完全一致', funnelOk, {
    stageMap, mStageMap, followUp: fd && fd.followUp, monthLeads: fd && fd.monthLeads,
  });

  db.prepare(`
    INSERT INTO member_cards (id, card_type_id, card_type_name, billing_mode, student_id, student_name,
      total_classes, remaining_classes, used_classes, activated_at, expires_at, status, order_id, created_at, updated_at)
    VALUES ('c_ren_1', 'ct_1', '续费测试卡', 'count', 'st_active', '活跃宝', 10, 2, 8, ?, ?, 'active', '', ?, ?)
  `).run(tNow - 10 * 86400000, tNow + 5 * 86400000, tNow, tNow);
  db.prepare(`
    INSERT INTO follow_ups (id, target_type, target_id, task_type, status, reason, due_at, created_at)
    VALUES ('fu_old', 'student', 'st_active', 'renewal', 'pending', '旧跟进', ?, ?),
           ('fu_new', 'student', 'st_active', 'low_class', 'pending', '最新跟进', ?, ?),
           ('fu_done', 'student', 'st_active', 'renewal', 'done', '已完成', ?, ?)
  `).run(tNow + 86400000, tNow - 5000, tNow + 86400000, tNow - 1000, tNow + 86400000, tNow);
  const lowRes = callRoute(growthRouter, 'get', '/low-classes', { query: { threshold: '5' } });
  const lowItem = ((lowRes.body && lowRes.body.data && lowRes.body.data.list) || []).find((x) => x.studentId === 'st_active');
  const fuOk = !!lowItem && lowItem.followUp && lowItem.followUp.id === 'fu_new' && lowItem.followUp.reason === '最新跟进';
  check('性能优化等价性：growth batchPendingFollowUps 批量关联最新 pending 跟进', fuOk, { lowItem });
}

// ============================================================================
// 8. 性能优化等价性：students GET /home/data 批量聚合排期报名与签到数
// ============================================================================
{
  const tNow = Date.now();
  const today = formatDate(tNow);
  db.pragma('foreign_keys = OFF');
  db.exec('DELETE FROM attendances; DELETE FROM enrollments; DELETE FROM schedules;');
  db.pragma('foreign_keys = ON');
  db.prepare(`
    INSERT INTO schedules (id, course_id, course_name, teacher_id, teacher_name, classroom_id, classroom_name,
      date, start_time, end_time, max_students, enrolled_count, status, created_at, updated_at)
    VALUES ('hd_s1', 'c1', '体能课A', '', '王教练', '', '一号馆', ?, '09:00', '10:00', 10, 2, 'scheduled', ?, ?),
           ('hd_s2', 'c1', '体能课B', '', '李教练', '', '二号馆', ?, '11:00', '12:00', 10, 0, 'scheduled', ?, ?)
  `).run(today, tNow, tNow, today, tNow, tNow);
  db.prepare(`
    INSERT INTO enrollments (id, student_id, student_name, course_id, course_name, schedule_id, status, enrolled_at, created_at, updated_at)
    VALUES ('hd_e1', 'st_active', '活跃宝', 'c1', '体能课A', 'hd_s1', 'active', ?, ?, ?),
           ('hd_e2', 'st_paused', '暂停宝', 'c1', '体能课A', 'hd_s1', 'active', ?, ?, ?)
  `).run(tNow, tNow, tNow, tNow, tNow, tNow);
  db.prepare(`
    INSERT INTO attendances (id, schedule_id, student_id, date, status, checkin_time, created_at)
    VALUES ('hd_a1', 'hd_s1', 'st_active', ?, 'present', ?, ?),
           ('hd_a2', 'hd_s1', 'st_paused', ?, 'absent', ?, ?)
  `).run(today, tNow, tNow, today, tNow, tNow);

  const staffHome = callRoute(studentsRouter, 'get', '/home/data', { userRole: 'admin', openid: 'admin_openid' });
  const parentHome = callRoute(studentsRouter, 'get', '/home/data', { userRole: 'parent', openid: 'phone_13600000001' });
  const sCls = ((staffHome.body && staffHome.body.data && staffHome.body.data.todayClasses) || []);
  const pCls = ((parentHome.body && parentHome.body.data && parentHome.body.data.todayClasses) || []);
  const s1Staff = sCls.find((x) => x.id === 'hd_s1');
  const s1Parent = pCls.find((x) => x.id === 'hd_s1');
  const s2Staff = sCls.find((x) => x.id === 'hd_s2');
  const homeOk = sCls.length === 2
    && s1Staff && s1Staff.checkedInCount === 1 && s1Staff.enrolledNames.includes('活跃宝') && s1Staff.enrolledNames.includes('暂停宝')
    && s2Staff && s2Staff.checkedInCount === 0 && s2Staff.enrolledNames === ''
    && s1Parent && s1Parent.isEnrolled === true && s1Parent.enrolledNames === '活跃宝' && !s1Parent.enrolledNames.includes('暂停宝');
  check('性能优化等价性：students GET /home/data 批量聚合排期报名/签到与家长脱敏一致', homeOk, {
    s1Staff, s1Parent, s2Staff,
  });
}

console.log(`\n反例不变量与批量聚合等价性质测试：${passed}/${passed + failed} PASS${failed ? ` (${failed} FAIL)` : ''}`);
process.exit(failed ? 1 : 0);
