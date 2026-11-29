#!/usr/bin/env node
/**
 * GT-08 判别性回归：部署停服确认缺口
 *
 * 运行时用假的 curl（永远成功）模拟「旧进程仍健康」，验证：
 *   · service.sh 默认仍幂等返回 0（不改变 start/ensure 既有行为）；
 *   · SERVICE_REQUIRE_FRESH_START=1 时拒绝复用旧进程并返回 1。
 * 静态部分确认 deploy.sh 在等待循环后有断言，且启动调用带该标志。
 *
 * 运行：node tools/service-stop-gate-test.mjs
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let passed = 0
const rec = (name, ok, detail) => {
  assert.ok(ok, `${name}${detail ? ' — ' + detail : ''}`)
  passed++
  console.log(`  [PASS] ${name}`)
}

const deploy = fs.readFileSync(path.join(ROOT, 'deploy.sh'), 'utf8')
rec('deploy.sh 等待循环后有健康检查断言',
  /if curl -sf -m 2 "http:\/\/localhost:\$\{PORT\}\/api\/health"[\s\S]{0,200}旧服务在 15 秒后仍响应健康检查/.test(deploy),
  '未找到停服失败断言')
rec('deploy.sh 启动调用显式要求新进程', deploy.includes('SERVICE_REQUIRE_FRESH_START=1 bash tools/service.sh start'),
  '未设置 SERVICE_REQUIRE_FRESH_START')
const service = fs.readFileSync(path.join(ROOT, 'tools/service.sh'), 'utf8')
rec('service.sh 仅在显式标志下拒绝复用旧进程',
  service.includes('SERVICE_REQUIRE_FRESH_START:-0') && service.includes('return 1'),
  '标志或拒绝分支缺失')

const fakeBin = fs.mkdtempSync(path.join(os.tmpdir(), 'gt08-fake-curl-'))
try {
  const curl = path.join(fakeBin, 'curl')
  fs.writeFileSync(curl, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const env = {
    ...process.env,
    PATH: fakeBin + ':' + (process.env.PATH || ''),
    PORT: '39999',
  }

  const plain = spawnSync('bash', ['tools/service.sh', 'start'], { cwd: ROOT, env, encoding: 'utf8' })
  rec('默认模式保持幂等（健康仍通则返回 0）',
    plain.status === 0 && /服务已在运行/.test(plain.stdout), `${plain.status} ${plain.stdout}${plain.stderr}`)

  const strict = spawnSync('bash', ['tools/service.sh', 'start'], {
    cwd: ROOT, env: { ...env, SERVICE_REQUIRE_FRESH_START: '1' }, encoding: 'utf8',
  })
  rec('部署模式拒绝复用旧进程（返回 1）',
    strict.status === 1 && /旧服务仍在响应健康检查/.test(strict.stderr),
    `${strict.status} ${strict.stdout}${strict.stderr}`)
} finally {
  fs.rmSync(fakeBin, { recursive: true, force: true })
}

console.log(`\n部署停服确认门禁自测：${passed}/${passed} 通过`)
