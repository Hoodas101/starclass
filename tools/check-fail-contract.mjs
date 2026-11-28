#!/usr/bin/env node
/**
 * 失败响应体契约审计（只读，不改变任何对外响应）
 *
 * 权威实现：backend/utils/index.js 的 fail()/safeFail()（同体别名）。
 * 契约：routes/*.js 与 server.js 中所有 res.status(N).json({...}) 都必须委托
 *       fail/safeFail，保证 {code, data, message} 信封只有一份实现；
 *       仅微信支付回调的 FAIL 协议体允许裸响应（5 处，带数量白名单）。
 *
 * 用法：
 *   node tools/check-fail-contract.mjs
 *   node tools/check-fail-contract.mjs --json
 *   node tools/check-fail-contract.mjs --root /path/to/repo   # 供自测注入夹具
 *
 * 退出码：0=契约成立；1=出现非白名单裸响应、白名单失效/数量漂移、或扫描不到响应（防静默跳过）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const rootArg = process.argv.indexOf('--root')
if (rootArg >= 0 && !process.argv[rootArg + 1]) {
  console.error('--root 需要目录参数')
  process.exit(1)
}
const ROOT = rootArg >= 0 ? path.resolve(process.argv[rootArg + 1]) : path.resolve(scriptDir, '..')

const ALLOWED_BARE_RESPONSES = [
  {
    file: 'backend/routes/wxpay.js',
    marker: "code: 'FAIL'",
    expected: 5,
    reason: '微信支付回调协议要求 FAIL 响应体，不能改为业务码信封',
  },
]

const REGEX_PREFIX = new Set(['', '(', '=', ':', ',', '[', '!', '&', '|', '?', '{', ';', '+', '-', '*', '%', '~', '^', '<', '>'])
const REGEX_WORDS = new Set(['return', 'case', 'throw', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void'])

/**
 * 剥离注释并按需保留字符串/正则内容。
 * blankStrings=true：字符串与正则内容置为空格（保留换行），用于错误响应判定；
 * blankStrings=false：原样保留字面量，用于白名单标记（如 code: 'FAIL'）匹配。
 * 不把 `/'/g` 里的引号当字符串起点，也不把字符串里的 `/*` 当注释起点。
 */
function stripComments(src, blankStrings = false) {
  let out = ''
  let i = 0
  let state = 'code'
  let quote = null
  let regexClass = false
  let lastSig = ''
  let word = ''
  const emitLiteral = (ch) => { out += blankStrings ? (ch === '\n' ? '\n' : ' ') : ch }
  const isRegexStart = () => REGEX_PREFIX.has(lastSig) || REGEX_WORDS.has(lastSig)

  while (i < src.length) {
    const c = src[i]
    const n = src[i + 1]

    if (state === 'block') {
      if (c === '*' && n === '/') { state = 'code'; i += 2; continue }
      out += c === '\n' ? '\n' : ' '
      i++
      continue
    }
    if (state === 'line') {
      if (c === '\n') { state = 'code'; out += '\n' }
      i++
      continue
    }
    if (state === 'string') {
      emitLiteral(c)
      if (c === '\\') { if (n !== undefined) emitLiteral(n); i += 2; continue }
      if (c === quote) { state = 'code'; quote = null; lastSig = 'x' }
      i++
      continue
    }
    if (state === 'regex') {
      emitLiteral(c)
      if (c === '\\') { if (n !== undefined) emitLiteral(n); i += 2; continue }
      if (c === '[') regexClass = true
      else if (c === ']') regexClass = false
      else if (c === '/' && !regexClass) { state = 'code'; lastSig = 'x' }
      i++
      continue
    }

    if (/[A-Za-z0-9_$]/.test(c)) { word += c; out += c; i++; continue }
    if (word) { lastSig = word; word = '' }
    if (/\s/.test(c)) { out += c; i++; continue }

    if (c === '/' && n === '/') { state = 'line'; i += 2; continue }
    if (c === '/' && n === '*') { state = 'block'; i += 2; continue }
    if (c === '/' && isRegexStart()) { state = 'regex'; regexClass = false; emitLiteral(c); i++; continue }
    if (c === "'" || c === '"' || c === '`') { state = 'string'; quote = c; emitLiteral(c); i++; continue }

    out += c
    lastSig = c
    i++
  }
  return out
}

const lineOf = (src, index) => src.slice(0, index).split('\n').length

/**
 * 在空白化字符串后的代码视图上做全局匹配，因此跨行 `res.status(\n500\n)` 也能识别；
 * 真实响应语句均以 res / return res 起始，字符串里的伪语句已被空白化。
 */
function scanFile(full) {
  const rel = path.relative(ROOT, full).split(path.sep).join('/')
  const src = fs.readFileSync(full, 'utf8')
  const code = stripComments(src, true)
  const textLines = stripComments(src, false).split('\n')
  const found = []
  // 状态码既可能是字面量 500，也可能是变量 status（Express 客户端错误兜底）。
  // 这里只排除嵌套括号，足以覆盖当前仓库形态，避免动态状态码成为审计盲区。
  const statusResponse = /res\s*\.\s*status\s*\(\s*([^()]*?)\s*\)\s*\.\s*json\s*\(/g

  for (const m of code.matchAll(statusResponse)) {
    const line = lineOf(code, m.index)
    const lineStart = code.lastIndexOf('\n', m.index - 1) + 1
    const prefix = code.slice(lineStart, m.index).trim()
    // 前缀可以是 `if (!ok) return` 这类守卫语句；只要求最后一段是 return/await，
    // 避免把字符串/注释里的伪语句纳入，同时不漏掉单行条件返回。
    if (prefix && !/(?:^|\s)(?:return|await)$/.test(prefix)) continue
    const tail = code.slice(m.index + m[0].length, m.index + m[0].length + 300)
    found.push({
      file: rel,
      line,
      status: m[1],
      canonical: /^\s*(?:safeFail|fail)\s*\(/.test(tail),
      source: (textLines[line - 1] || '').trim(),
    })
  }

  return {
    found,
    failCalls: [...code.matchAll(/\b(?:safeFail|fail)\s*\(/g)].length,
    throws: [...code.matchAll(/\bthrow\b/g)].length,
  }
}

function main() {
  const routesDir = path.join(ROOT, 'backend', 'routes')
  const server = path.join(ROOT, 'backend', 'server.js')
  if (!fs.existsSync(routesDir) || !fs.existsSync(server)) {
    console.error(`扫描目标不存在：${ROOT}（需包含 backend/routes 与 backend/server.js）`)
    process.exit(1)
  }
  const files = [
    ...fs.readdirSync(routesDir).filter((f) => f.endsWith('.js')).sort().map((f) => path.join(routesDir, f)),
    server,
  ]

  const bare = []
  const byFile = []
  const byStatus = {}
  let canonical = 0
  let failCalls = 0
  let throws = 0
  for (const full of files) {
    const r = scanFile(full)
    const rel = path.relative(ROOT, full).split(path.sep).join('/')
    const fileCanonical = r.found.filter((h) => h.canonical).length
    const fileBare = r.found.length - fileCanonical
    byFile.push({ file: rel, statusResponses: r.found.length, canonical: fileCanonical, bare: fileBare })
    failCalls += r.failCalls
    throws += r.throws
    for (const hit of r.found) {
      byStatus[hit.status] = (byStatus[hit.status] || 0) + 1
      if (hit.canonical) canonical++
      else bare.push(hit)
    }
  }

  const stale = []
  for (const rule of ALLOWED_BARE_RESPONSES) {
    const matches = bare.filter((b) => b.file === rule.file && b.source.includes(rule.marker))
    if (matches.length !== rule.expected) {
      stale.push({
        file: rule.file,
        marker: rule.marker,
        expected: rule.expected,
        actual: matches.length,
        reason: '白名单数量/标记漂移：协议响应体已变化或白名单需更新',
      })
    } else {
      matches.forEach((hit) => { hit.allowed = true; hit.reason = rule.reason })
    }
  }
  const violations = bare.filter((b) => !b.allowed)
  const total = canonical + bare.length
  const ok = total > 0 && canonical > 0 && violations.length === 0 && stale.length === 0

  const report = {
    ok,
    root: ROOT,
    files: files.length,
    counts: {
      statusResponses: total,
      canonical,
      bare: bare.length,
      allowedBare: bare.length - violations.length,
      byStatus,
      failCalls,
      throwKeywords: throws,
    },
    byFile,
    bareResponses: bare.map(({ file, line, status, source, allowed, reason }) => ({
      file, line, status, source, allowed: !!allowed, reason: reason || null,
    })),
    violations: violations.map(({ file, line, status, source }) => ({ file, line, status, source })),
    staleWhitelist: stale,
  }

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log('星课 StarClass · 失败响应体契约审计（只读）')
    console.log(`扫描文件：${report.files}；res.status(N).json：${report.counts.statusResponses}；委托 fail/safeFail：${report.counts.canonical}`)
    console.log(`按状态：${JSON.stringify(report.counts.byStatus)}`)
    console.log(`裸响应：${report.counts.bare}（白名单 ${report.counts.allowedBare}，越界 ${report.violations.length}）`)
    console.log(`fail/safeFail 调用：${report.counts.failCalls}；throw 关键字：${report.counts.throwKeywords}（仅记录，不判定）`)
    for (const b of report.bareResponses) {
      console.log(`  [${b.allowed ? '允许' : '越界'}] ${b.file}:${b.line} (${b.status}) ${b.source}`)
      if (b.allowed) console.log(`         理由：${b.reason}`)
    }
    for (const s of report.staleWhitelist) {
      console.log(`  [失效] ${s.file} 标记 ${s.marker} 命中 ${s.actual}/${s.expected}：${s.reason}`)
    }
    console.log(ok ? '✓ 失败响应体契约成立' : '✗ 失败响应体契约被破坏')
  }
  process.exit(ok ? 0 : 1)
}

main()
