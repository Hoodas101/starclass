#!/usr/bin/env node
// 配置契约门禁：确保文档声明的默认值与代码实际默认一致
//
// 检查三类漂移：
//  1) .env.example 中出现的键，必须能在代码或部署脚本中找到读取点（防幽灵配置项）
//  2) 已知关键项的值/语义必须与代码默认一致（防 RATE_MAX=500 vs 600 类漂移）
//  3) 代码中实际使用但文档未列的安全/解析类配置必须补登（防文档缺口）
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const envDoc = read('.env.example')
// 扫描所有可能读取环境变量的源码，而非硬编码文件列表（否则会误报 backup.js 等）
function collectSources(dir, out = []) {
  if (!fs.existsSync(path.join(ROOT, dir))) return out
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (['node_modules', 'tests', 'reports', 'db', 'uploads', 'backups', 'dist'].includes(e.name)) continue
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) collectSources(rel, out)
    else if (/\.(js|cjs|mjs|sh)$/.test(e.name)) out.push(read(rel))
  }
  return out
}
const codeFiles = ['backend', 'tools'].flatMap((d) => collectSources(d))
  .concat(fs.readdirSync(ROOT).filter((f) => /\.(js|cjs|mjs|sh)$/.test(f) && fs.statSync(path.join(ROOT, f)).isFile()).map((f) => read(f)))
  .join('\n')

let fail = 0
const report = (name, ok, detail) => {
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
  if (!ok) fail++
}

// 1) RATE_MAX 默认值一致
const rateInDoc = envDoc.match(/#\s*RATE_MAX=(\d+)/)?.[1]
const rateInCode = read('backend/server.js').match(/RATE_MAX\s*=\s*parseInt\([^)]*\)\s*\|\|\s*(\d+)/)?.[1]
report('RATE_MAX 文档与代码默认一致',
  !!rateInDoc && rateInDoc === rateInCode,
  `env.example=${rateInDoc} code=${rateInCode}`)

// 2) 关键安全/解析配置必须已在文档中声明
for (const key of ['PARENT_PHONE_LOGIN', 'FORCE_PASSWORD_CHANGE', 'STAFF_DEFAULT_PASSWORD',
  'DATE_TWO_DIGIT_WINDOW', 'DATE_TWO_DIGIT_CENTURY', 'RATE_MAX', 'ENABLE_HSTS',
  'ENABLE_JOB_WORKER', 'SEED_DEMO_DATA', 'TRUST_PROXY']) {
  report(`${key} 已在 .env.example 声明`, new RegExp(`#\\s*${key}=`).test(envDoc))
}

// 3) 幽灵配置项：文档声明的键应在代码/脚本中有读取点
// 排除纯示例占位（WX_/CORS_ORIGINS 等已明确为可选接入项）
const declared = [...envDoc.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1])
const ghosts = declared.filter((k) =>
  !codeFiles.includes(k) && !['WX_APPID', 'WX_SECRET', 'WX_MCH_ID', 'WX_MCH_KEY', 'WX_NOTIFY_URL',
    'CORS_ORIGINS', 'SIMULATED_PAY_DISABLED', 'TZ', 'LOGIN_RATE_LIMIT'].includes(k))
report('无幽灵配置项（文档声明但代码不读）', ghosts.length === 0, ghosts.join(', '))

console.log(fail ? `\n配置契约校验失败：${fail} 处漂移` : '\n配置契约校验通过')
process.exit(fail ? 1 : 0)
