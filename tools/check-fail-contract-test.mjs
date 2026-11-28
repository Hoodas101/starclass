#!/usr/bin/env node
/**
 * check-fail-contract.mjs 的判别性自测：用临时夹具验证门禁既不是"永远绿"，也不误报。
 *
 * 用例：
 *   1) 合法夹具（含注释/字符串中的 500 与正则字面量里的单引号）→ exit 0
 *   2) 注入裸 500 → exit 1 且 violations=1
 *   3) 删除白名单命中 → exit 1 且 staleWhitelist=1
 *   4) 扫描不到任何 500 → exit 1（防静默跳过）
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const CHECK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-fail-contract.mjs')

const OK_ROUTE = `
const fail = (m) => ({ code: 1, data: null, message: m })
const safeFail = fail
module.exports = () => {
  const esc = 'x'.replace(/'/g, "''")
  // res.status(500).json({ code: 1 });
  const msg = 'res.status(500)'
  res.status(500).json(safeFail('ok'));
  return res.status(500).json(fail('ok2'));
}
`
const WXPAY_ROUTE = `module.exports = () => {
  res.status(500).json({ code: 'FAIL', message: 'x' });
}
`
const SERVER = `app.use((req, res) => {
  res.status(500).json({ code: 500, data: null, message: 'x' });
});
`

function writeFixture(root) {
  fs.mkdirSync(path.join(root, 'backend', 'routes'), { recursive: true })
  fs.writeFileSync(path.join(root, 'backend', 'routes', 'ok.js'), OK_ROUTE)
  fs.writeFileSync(path.join(root, 'backend', 'routes', 'wxpay.js'), WXPAY_ROUTE)
  fs.writeFileSync(path.join(root, 'backend', 'server.js'), SERVER)
}

function run(root) {
  const res = spawnSync(process.execPath, [CHECK, '--root', root, '--json'], { encoding: 'utf8' })
  assert.ok(res.stdout, `门禁未输出 JSON：${res.stderr}`)
  return { status: res.status, report: JSON.parse(res.stdout) }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fail-contract-'))
try {
  writeFixture(tmp)
  const valid = run(tmp)
  assert.equal(valid.status, 0)
  assert.equal(valid.report.ok, true)
  assert.equal(valid.report.counts.status500, 4)
  assert.equal(valid.report.counts.canonical500, 2)
  assert.equal(valid.report.counts.bare500, 2)
  console.log('✓ 合法夹具通过；注释/字符串中的 500 与正则单引号均未误报')

  fs.writeFileSync(path.join(tmp, 'backend', 'routes', 'bad.js'), 'res.status(500).json({ code: 1 });\n')
  const violation = run(tmp)
  assert.equal(violation.status, 1)
  assert.equal(violation.report.violations.length, 1)
  assert.equal(violation.report.violations[0].file, 'backend/routes/bad.js')
  console.log('✓ 注入裸 500 后门禁变红，且定位到越界文件')

  fs.unlinkSync(path.join(tmp, 'backend', 'routes', 'bad.js'))
  fs.unlinkSync(path.join(tmp, 'backend', 'routes', 'wxpay.js'))
  const stale = run(tmp)
  assert.equal(stale.status, 1)
  assert.equal(stale.report.staleWhitelist.length, 1)
  console.log('✓ 白名单标记消失后门禁变红（防白名单腐化）')

  fs.unlinkSync(path.join(tmp, 'backend', 'routes', 'ok.js'))
  fs.writeFileSync(path.join(tmp, 'backend', 'server.js'), 'app.get("/", (req, res) => res.json({ ok: true }));\n')
  const empty = run(tmp)
  assert.equal(empty.status, 1)
  assert.equal(empty.report.ok, false)
  console.log('✓ 扫描不到 500 时门禁变红（防静默跳过）')

  console.log('\n失败响应体契约门禁自测：4/4 通过')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
