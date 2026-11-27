'use strict';
/**
 * 消息已读全量的双实现合一回归（批次8 / G03）。
 *
 * POST /read-all 与 PUT /read-all 必须行为一致：都写 notification_reads（广播已读）。
 * PUT 旧实现只更新个人通知、漏写广播已读，导致送达统计污染。
 *
 * 判别性：把 PUT 改回残缺实现（不调用 markAllRead）→ 用例变红。
 */
// 独占端口：3095~3099/3101~3103/3110~3111 已被其他套件占用，避免并行分片时 EADDRINUSE。
process.env.PORT = process.env.PORT || '3112';
const { bootstrap, resolveStaffIdentities } = require('./_bootstrap.cjs');
bootstrap('/tmp/edu-test-readall');

const Database = require('better-sqlite3');
const { generateToken, now } = require('../utils');

const BASE = `http://localhost:${process.env.PORT}`;
let passed = 0, failed = 0;
const rec = (name, ok, detail) => {
  if (ok) passed++; else failed++;
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : '  -> ' + (detail || '')}`);
};
const call = async (method, p, token) => {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  });
  let data = null; try { data = await res.json(); } catch (e) { /* ignore */ }
  return { status: res.status, data };
};

async function main() {
  await require('../server');
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + '/api/health')).status === 200) break; } catch (e) {}
    await new Promise((r) => setTimeout(r, 200));
  }
  const db = new Database(process.env.DB_PATH);
  const IDS = resolveStaffIdentities(db);
  const tvOf = (openid) => (db.prepare('SELECT token_version FROM users WHERE openid = ?').get(openid) || {}).token_version || 0;
  const parent = 'wx_parent_001';
  const tok = generateToken({ openid: parent, role: 'parent', tv: tvOf(parent) });

  // 造一条全局广播（非定向、无勿扰），应被 read-all 标记为已读
  const bcId = 'ntf_readall_bc';
  db.prepare(`INSERT OR REPLACE INTO notifications
    (id,user_id,title,content,status,is_broadcast,group_name,category,created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(bcId, '', '已读回归广播', '内容', 'sent', 1, '', 'system', now());
  db.prepare('DELETE FROM notification_reads WHERE notification_id = ?').run(bcId);

  // 1. PUT 路径（曾残缺）
  const putRes = await call('PUT', '/api/messages/read-all', tok);
  rec('PUT /read-all 返回 code 0', putRes.data && putRes.data.code === 0, JSON.stringify(putRes.data));
  const readAfterPut = db.prepare('SELECT 1 FROM notification_reads WHERE notification_id = ? AND user_id = ?').get(bcId, parent);
  rec('PUT /read-all 写入广播已读记录', !!readAfterPut, '漏写会导致广播重复显示未读/送达统计污染');

  // 2. POST 路径（权威实现）
  db.prepare('DELETE FROM notification_reads WHERE notification_id = ?').run(bcId);
  const postRes = await call('POST', '/api/messages/read-all', tok);
  rec('POST /read-all 返回 code 0', postRes.data && postRes.data.code === 0, JSON.stringify(postRes.data));
  const readAfterPost = db.prepare('SELECT 1 FROM notification_reads WHERE notification_id = ? AND user_id = ?').get(bcId, parent);
  rec('POST /read-all 写入广播已读记录', !!readAfterPost);

  // 3. 两路径响应一致
  rec('PUT 与 POST 响应一致',
    JSON.stringify(putRes.data) === JSON.stringify(postRes.data),
    `PUT=${JSON.stringify(putRes.data)} POST=${JSON.stringify(postRes.data)}`);

  db.close();
  console.log(`\n已读全量一致性：${passed} PASS / ${failed} FAIL`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
