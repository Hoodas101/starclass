#!/usr/bin/env node
/**
 * 失败响应体契约审计（只读，不改变任何对外响应）
 *
 * 权威实现：backend/utils/index.js 的 fail()/safeFail()（同体别名）。
 * 契约：routes/*.js 与 server.js 中的 res.status(500) 必须委托 fail/safeFail；
 *       仅两处有协议理由的裸响应允许白名单（wxpay 回调 FAIL / Express 兜底 500）。
 *
 * 用法：
 *   node tools/check-fail-contract.mjs
 *   node tools/check-fail-contract.mjs --json
 *   node tools/check-fail-contract.mjs --root /path/to/repo   # 供自测注入夹具
 *
 * 退出码：0=契约成立；1=出现非白名单裸 500、白名单失效、或未扫描到任何 500（防静默跳过）。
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

const ALLOWED_BARE_500 = [
  {
    file: 'backend/routes/wxpay.js',
    marker: "code: 'FAIL'",
    reason: '微信支付回调协议要求 FAIL 响应体，不能改为业务码信封',
  },
  {
    file: 'backend/server.js',
    marker: 'code: 500, data: null',
    reason: 'Express 兜底错误中间件，必须返回固定 500 信封',
  },
]

/**
 * 逐行扫描并剥离注释；这里刻意不写完整 JS lexer。
 * 理由：本仓库的 500 响应均为单行表达式，且正则字面量中可能出现引号
 * （settings.js 的 `tmp.replace(/'/g, "''")`），轻量字符串状态机会被正则误判为字符串。
 * 处理规则：跨行块注释状态 + 行内 // 截断 + 语句必须以 res / return res 起始。
 * canonical 与白名单标记只在截断后的代码段上判定，注释不能伪造通过。
 */
function scanFile(full) {
  const rel = path.relative(ROOT, full).split(path.sep).join('/')
  const src = fs.readFileSync(full, 'utf8')
  const found = []
  let failCalls = 0
  let throws = 0
  let inBlock = false

  src.split('\n').forEach((line, idx) => {
    let effective = line
    if (inBlock) {
      const end = effective.indexOf('*/')
      if (end < 0) return
      effective = effective.slice(end + 2)
      inBlock = false
    }
    // 删除本行块注释段，保留其后的代码；未闭合则记录跨行状态并截断。
    for (;;) {
      const bs = effective.indexOf('/*')
      const ls = effective.indexOf('//')
      if (bs >= 0 && (ls < 0 || bs < ls)) {
        const be = effective.indexOf('*/', bs + 2)
        if (be < 0) { inBlock = true; effective = effective.slice(0, bs); break }
        effective = effective.slice(0, bs) + ' '.repeat(be + 2 - bs) + effective.slice(be + 2)
        continue
      }
      if (ls >= 0) effective = effective.slice(0, ls)
      break
    }

    const code = effective.trim()
    if (!code) return
    const statusIdx = effective.search(/res\s*\.\s*status\s*\(\s*500\s*\)/)
    // 真实响应语句均以 res / return res 起始；字符串里的日志文案（如 const msg = 'res.status(500)'）不算。
    if (statusIdx >= 0 && /^(?:return\s+)?(?:await\s+)?res\b/.test(code)) {
      found.push({
        file: rel,
        line: idx + 1,
        canonical: /\.\s*json\s*\(\s*(?:safeFail|fail)\s*\(/.test(effective.slice(statusIdx)),
        source: code,
      })
    }
    failCalls += (code.match(/\b(?:safeFail|fail)\s*\(/g) || []).length
    throws += (code.match(/\bthrow\b/g) || []).length
  })

  return { found, failCalls, throws }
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
  let canonical = 0
  let failCalls = 0
  let throws = 0
  for (const full of files) {
    const r = scanFile(full)
    const rel = path.relative(ROOT, full).split(path.sep).join('/')
    const fileCanonical = r.found.filter((h) => h.canonical).length
    const fileBare = r.found.length - fileCanonical
    byFile.push({ file: rel, status500: r.found.length, canonical500: fileCanonical, bare500: fileBare })
    failCalls += r.failCalls
    throws += r.throws
    for (const hit of r.found) {
      if (hit.canonical) canonical++
      else bare.push(hit)
    }
  }

  const stale = []
  for (const rule of ALLOWED_BARE_500) {
    const hit = bare.find((b) => b.file === rule.file && b.source.includes(rule.marker))
    if (!hit) stale.push({ file: rule.file, marker: rule.marker, reason: '白名单标记未命中：响应体已变化或白名单需更新' })
    else { hit.allowed = true; hit.reason = rule.reason }
  }
  const violations = bare.filter((b) => !b.allowed)
  const total500 = canonical + bare.length
  const ok = total500 > 0 && canonical > 0 && violations.length === 0 && stale.length === 0

  const report = {
    ok,
    root: ROOT,
    files: files.length,
    counts: {
      status500: total500,
      canonical500: canonical,
      bare500: bare.length,
      allowedBare500: bare.length - violations.length,
      failCalls,
      throwKeywords: throws,
    },
    byFile,
    bare500: bare.map(({ file, line, source, allowed, reason }) => ({ file, line, source, allowed: !!allowed, reason: reason || null })),
    violations: violations.map(({ file, line, source }) => ({ file, line, source })),
    staleWhitelist: stale,
  }

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log('星课 StarClass · 失败响应体契约审计（只读）')
    console.log(`扫描文件：${report.files}；res.status(500)：${report.counts.status500}；委托 fail/safeFail：${report.counts.canonical500}`)
    console.log(`裸 500：${report.counts.bare500}（白名单 ${report.counts.allowedBare500}，越界 ${report.violations.length}）`)
    console.log(`fail/safeFail 调用：${report.counts.failCalls}；throw 关键字：${report.counts.throwKeywords}（仅记录，不判定）`)
    for (const b of report.bare500) {
      console.log(`  [${b.allowed ? '允许' : '越界'}] ${b.file}:${b.line} ${b.source}`)
      if (b.allowed) console.log(`         理由：${b.reason}`)
    }
    for (const s of report.staleWhitelist) console.log(`  [失效] ${s.file} 未命中标记 ${s.marker}`)
    console.log(ok ? '✓ 失败响应体契约成立' : '✗ 失败响应体契约被破坏')
  }
  process.exit(ok ? 0 : 1)
}

main()
