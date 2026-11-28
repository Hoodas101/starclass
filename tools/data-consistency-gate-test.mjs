#!/usr/bin/env node
/**
 * 部署后数据巡检门禁（A05）判别性自测
 *
 * 验证两件事：
 *   1) deploy.sh 的巡检发生在「动 dist / 停服务」之前，默认 warn、OPT-IN strict；
 *   2) 巡检工具本身在干净库/割裂库/缺库三种输入下退出码为 0/0|1/2。
 *
 * 不调用完整 deploy.sh（会装依赖、构建、起服务）；只检查其接线与巡检链路。
 * 运行：node tools/data-consistency-gate-test.mjs
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const run = (args, env = process.env, cwd = ROOT) =>
  spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8' })

let passed = 0
const rec = (name, ok, detail) => {
  assert.ok(ok, `${name}${detail ? ' — ' + detail : ''}`)
  passed++
  console.log(`  [PASS] ${name}`)
}

// ── 静态接线 ──
const deploy = fs.readFileSync(path.join(ROOT, 'deploy.sh'), 'utf8')
const gateIdx = deploy.indexOf('node tools/data-consistency-check.js')
const distIdx = deploy.indexOf('DIST_SNAPSHOT=')
const serviceIdx = deploy.indexOf('bash stop-all.sh')
rec('deploy.sh 接入数据巡检', gateIdx > 0, '未找到巡检调用')
rec('巡检早于 dist 快照与停服', distIdx > gateIdx && serviceIdx > gateIdx,
  `gate=${gateIdx} dist=${distIdx} stop=${serviceIdx}`)
rec('默认模式为 warn（存量异常不阻断）', deploy.includes('case "${DATA_CHECK:-warn}" in'),
  '未找到 DATA_CHECK 默认 warn')
rec('仅 strict 分支追加 --strict',
  /if \[ "\$\{DATA_CHECK:-warn\}" = "strict" \]; then CHECK_ARGS="--strict"/.test(deploy),
  '--strict 不在条件分支内')
rec('缺库（exit 2）始终阻断', /CHECK_CODE.*-eq 2/.test(deploy), '未处理巡检 exit 2')

// ── 运行链路 ──
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-data-gate-'))
const dbPath = path.join(tmp, 'data.db')
const env = { ...process.env, DB_PATH: dbPath }
try {
  const init = run(['db/init.js'], env, path.join(ROOT, 'backend'))
  rec('隔离库初始化成功', init.status === 0, init.stderr.slice(0, 200))
  const seed = run(['db/seed.js'], env, path.join(ROOT, 'backend'))
  rec('隔离库种子数据成功', seed.status === 0, seed.stderr.slice(0, 200))

  const clean = run(['tools/data-consistency-check.js', '--strict'], env)
  rec('干净库 strict 巡检 exit 0', clean.status === 0, clean.stdout.slice(-300))

  const sqlite = path.join(ROOT, 'backend', 'node_modules', 'better-sqlite3')
  const corrupt = run(['-e', `
    const Database = require(${JSON.stringify(sqlite)});
    const db = new Database(process.env.DB_PATH);
    db.prepare("UPDATE member_cards SET order_id = NULL WHERE id = (SELECT id FROM member_cards LIMIT 1)").run();
    db.close();
  `], env)
  rec('注入订单-会员卡割裂成功', corrupt.status === 0, corrupt.stderr.slice(0, 200))

  const warn = run(['tools/data-consistency-check.js'], env)
  rec('割裂库 warn 模式仍 exit 0', warn.status === 0, warn.stdout.slice(-300))
  rec('warn 模式确实报告了异常', warn.stdout.includes('[高]'), warn.stdout.slice(-300))

  const strict = run(['tools/data-consistency-check.js', '--strict'], env)
  rec('割裂库 strict 模式 exit 1', strict.status === 1, strict.stdout.slice(-300))

  const missing = run(['tools/data-consistency-check.js', '--strict'],
    { ...env, DB_PATH: path.join(tmp, 'missing.db') })
  rec('缺库巡检 exit 2（部署可据此阻断）', missing.status === 2, missing.stderr.slice(0, 200))
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log(`\n部署后巡检门禁自测：${passed}/${passed} 通过`)
