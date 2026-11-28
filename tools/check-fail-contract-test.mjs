#!/usr/bin/env node
/**
 * check-fail-contract.mjs 的判别性自测：用临时夹具验证门禁既不是"永远绿"，也不误报。
 *
 * 用例：
 *   1) 合法夹具（含注释/字符串中的 500 与正则字面量里的单引号）→ exit 0
 *   2) 行尾注释伪造 fail/safeFail → exit 1
 *   3) 跨行块注释中的伪 500 → 不误报
 *   4) 行尾注释伪造白名单标记 → exit 1
 *   5) 字符串中的 /* 不能吞掉后续裸 500 → exit 1
 *   6) 注入裸 500 → exit 1 且 violations=1
 *   7) 删除白名单命中 → exit 1 且 staleWhitelist=1
 *   8) 跨行 res.status(500) → exit 1
 *   9) 多行模板字符串中的伪 500 → 不误报
 *  10) 扫描不到任何 500 → exit 1（防静默跳过）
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

  // 行尾注释不能伪造 canonical：// .json(fail( 不应让裸 500 过关
  const fakeCanonical = path.join(tmp, 'backend', 'routes', 'comment-fake.js')
  fs.writeFileSync(fakeCanonical, 'res.status(500).json({ code: 1 }); // .json(fail(\n')
  const canonicalBypass = run(tmp)
  assert.equal(canonicalBypass.status, 1)
  assert.equal(canonicalBypass.report.violations.length, 1)
  assert.equal(canonicalBypass.report.violations[0].file, 'backend/routes/comment-fake.js')
  fs.unlinkSync(fakeCanonical)
  console.log('✓ 行尾注释不能伪造 fail/safeFail 委托')

  // 跨行块注释中的伪 500 不应误报
  const blockFake = path.join(tmp, 'backend', 'routes', 'block-fake.js')
  fs.writeFileSync(blockFake, '/*\nres.status(500).json({ code: 1 });\n*/\nmodule.exports = () => true\n')
  const blockResult = run(tmp)
  assert.equal(blockResult.status, 0)
  assert.equal(blockResult.report.counts.status500, 4)
  fs.unlinkSync(blockFake)
  console.log('✓ 跨行块注释中的伪 500 不误报')

  // 行尾注释不能伪造白名单标记
  fs.writeFileSync(path.join(tmp, 'backend', 'routes', 'wxpay.js'), `module.exports = () => {
  res.status(500).json({ code: 1 }); // code: 'FAIL'
}
`)
  const markerBypass = run(tmp)
  assert.equal(markerBypass.status, 1)
  assert.equal(markerBypass.report.staleWhitelist.length, 1)
  assert.equal(markerBypass.report.violations.length, 1)
  fs.writeFileSync(path.join(tmp, 'backend', 'routes', 'wxpay.js'), WXPAY_ROUTE)
  console.log('✓ 行尾注释不能伪造白名单标记')

  // 字符串里的 /* 不能开启块注释并吞掉后续真实裸 500
  const stringBlockFake = path.join(tmp, 'backend', 'routes', 'string-block-fake.js')
  fs.writeFileSync(stringBlockFake, `res.status(500).json(fail({ code: '/*' }));
res.status(500).json({ code: 1 });
`)
  const swallow = run(tmp)
  assert.equal(swallow.status, 1)
  assert.equal(swallow.report.violations.length, 1)
  assert.equal(swallow.report.violations[0].file, 'backend/routes/string-block-fake.js')
  assert.equal(swallow.report.violations[0].line, 2)
  fs.unlinkSync(stringBlockFake)
  console.log('✓ 字符串中的 /* 不会吞掉后续裸 500')

  // 跨行响应表达式不能被逐行匹配漏掉
  const multiBare = path.join(tmp, 'backend', 'routes', 'multi-bare.js')
  fs.writeFileSync(multiBare, `res.status(
  500
).json({ code: 1 });
`)
  const multiResult = run(tmp)
  assert.equal(multiResult.status, 1)
  assert.equal(multiResult.report.violations.length, 1)
  assert.equal(multiResult.report.violations[0].file, 'backend/routes/multi-bare.js')
  fs.unlinkSync(multiBare)
  console.log('✓ 跨行 res.status(500) 不再漏报')

  // 多行模板字符串中的伪语句不应误报
  const templateFake = path.join(tmp, 'backend', 'routes', 'template-fake.js')
  fs.writeFileSync(templateFake, 'const t = `\nres.status(500).json({ code: 1 });\n`\nmodule.exports = t\n')
  const templateResult = run(tmp)
  assert.equal(templateResult.status, 0)
  assert.equal(templateResult.report.counts.status500, 4)
  fs.unlinkSync(templateFake)
  console.log('✓ 多行模板字符串中的伪 500 不误报')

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

  console.log('\n失败响应体契约门禁自测：10/10 通过')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
