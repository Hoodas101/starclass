#!/usr/bin/env node
// 默认权限表跨端契约门禁
//
// 权威源：backend/utils/index.js 的 DEFAULT_PERMS（resolvePerms 实际鉴权使用）。
// 校验对象：Web usePerm.js、小程序 app.js 的角色默认权限副本。
// 判定：集合相等（顺序无关），任一漂移即 exit 1。
//
// 用法：
//   node tools/check-perms-contract.mjs                          # 校验后端 + Web（主仓 CI）
//   node tools/check-perms-contract.mjs --with-miniprogram ../edu-admin-miniprogram
//                                                                 # 追加校验小程序副本
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')

/** 从一段 JS 源码中提取 DEFAULT_PERMS / defaults 对象的 { role: [perms] } */
function extractPerms(src, marker) {
  const idx = src.indexOf(marker)
  if (idx < 0) return null
  const open = src.indexOf('{', idx)
  if (open < 0) return null
  // 括号配对提取对象字面量
  let depth = 0, close = -1
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') { depth--; if (depth === 0) { close = i; break } }
  }
  if (close < 0) return null
  // 先剥离 // 与 /* */ 注释，避免注释里出现的示例键被误解析为真实权限
  const clean = src.slice(open + 1, close)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
  const result = {}
  // 逐行解析 role: [...]（权限表均为单行的简单字面量）
  for (const m of clean.matchAll(/(\w+)\s*:\s*\[([^\]]*)\]/g)) {
    const role = m[1]
    const perms = [...m[2].matchAll(/'([^']+)'|"([^"]+)"/g)].map((x) => x[1] || x[2])
    // 忽略非角色键（如配置对象里的其他数组字段）
    if (['admin', 'coach', 'sales'].includes(role)) {
      result[role] = perms.sort()
    }
  }
  return Object.keys(result).length ? result : null
}

// 前端三份副本均不含 admin 键：各端用 role==='admin' 直接放行（后端 resolvePerms 同理返回 ['*']）。
// 因此跨端可比较的语义域是 coach/sales；admin 单独校验后端权威即可。
const COMPARABLE_ROLES = ['coach', 'sales']

function comparable(obj) {
  const out = {}
  for (const r of COMPARABLE_ROLES) if (obj[r]) out[r] = obj[r]
  return out
}

function setKey(obj) {
  return Object.keys(obj).sort().map((r) => `${r}:${(obj[r] || []).join(',')}`).join('|')
}

function read(rel) {
  const p = path.isAbsolute(rel) ? rel : path.join(ROOT, rel)
  if (!fs.existsSync(p)) return { ok: false, err: `文件不存在: ${p}` }
  return { ok: true, src: fs.readFileSync(p, 'utf8'), file: p }
}

let fail = 0
const report = (name, ok, detail) => {
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
  if (!ok) fail++
}

// 1. 权威源
const auth = read('backend/utils/index.js')
if (!auth.ok) { console.error(auth.err); process.exit(1) }
const authority = extractPerms(auth.src, 'const DEFAULT_PERMS =')
if (!authority) { console.error('无法从后端解析权威 DEFAULT_PERMS'); process.exit(1) }
console.log('权威源 (backend/utils/index.js):', setKey(comparable(authority)))
report('后端 admin 权威为全权 [*]',
  Array.isArray(authority.admin) && authority.admin.length === 1 && authority.admin[0] === '*',
  JSON.stringify(authority.admin))

// 2. Web 副本（唯一定义已移至 constants/perms.js，零依赖常量模块）
const web = read('web-admin/src/constants/perms.js')
if (!web.ok) { console.error(web.err); process.exit(1) }
const webPerms = extractPerms(web.src, 'export const DEFAULT_PERMS =')
report('Web constants/perms.js 与后端权威一致',
  !!webPerms && setKey(comparable(webPerms)) === setKey(comparable(authority)),
  webPerms ? setKey(comparable(webPerms)) : '解析失败')

// 3. Web access.js / usePerm.js 不得再自带副本（防重复实现与循环依赖回归）
const access = read('web-admin/src/utils/access.js')
if (!access.ok) {
  report('Web access.js 存在且从 constants 导入', false, access.err)
} else {
  const hasLocalCopy = /const\s+DEFAULT_PERMS\s*=/.test(access.src)
  const hasImport = /import\s*\{[^}]*DEFAULT_PERMS[^}]*\}\s*from\s*'@\/constants\/perms'/.test(access.src)
  const hasUsePermImport = /from\s*'@\/composables\/usePerm'/.test(access.src)
  const hasPageAccessComposable = /export function usePageAccess/.test(access.src)
  report('Web access.js 无本地副本/无 usePerm 反向依赖/无响应式封装',
    !hasLocalCopy && hasImport && !hasUsePermImport && !hasPageAccessComposable)
}
const usePerm = read('web-admin/src/composables/usePerm.js')
if (usePerm.ok) {
  const hasLocalCopy = /const\s+DEFAULT_PERMS\s*=/.test(usePerm.src)
  report('Web usePerm.js 无本地副本（从 constants re-export）', !hasLocalCopy)
}

// 4. 小程序副本（可选）
const mpIdx = process.argv.indexOf('--with-miniprogram')
let mpRoot = null
let mpPerms = null
if (mpIdx >= 0) {
  mpRoot = process.argv[mpIdx + 1]
  if (!mpRoot) { console.error('--with-miniprogram 需要路径参数'); process.exit(1) }
  const mpFile = path.resolve(mpRoot, 'miniprogram/app.js')
  const mp = read(mpFile)
  if (!mp.ok) { console.error(mp.err); process.exit(1) }
  mpPerms = extractPerms(mp.src, 'const defaults =')
  report('小程序 app.js 与后端权威一致',
    !!mpPerms && setKey(comparable(mpPerms)) === setKey(comparable(authority)),
    mpPerms ? setKey(comparable(mpPerms)) : '解析失败')
}

// 5. notice 幽灵键（A02）
// 后端 /api/notifications/create 仅管理员可调用（messages.js 的 isAdminReq），
// 因此把 notice 当可授予权限只会制造「入口可见、点击 403」的幽灵功能。
// 本门禁钉死三端一致性：默认表不授予、员工勾选不展示、页面入口按角色判定。
const ghostInAuthority = ['coach', 'sales'].some((r) => (authority[r] || []).includes('notice'))
const ghostInWeb = webPerms && ['coach', 'sales'].some((r) => (webPerms[r] || []).includes('notice'))
const ghostInMini = mpPerms && ['coach', 'sales'].some((r) => (mpPerms[r] || []).includes('notice'))
report('notice 未进入任何非管理员默认权限表', !ghostInAuthority && !ghostInWeb && !ghostInMini,
  `authority=${ghostInAuthority} web=${!!ghostInWeb} mini=${!!ghostInMini}`)

const staff = read('web-admin/src/views/staff/index.vue')
report('Web 员工权限勾选不展示 notice',
  staff.ok && !/\{\s*key:\s*'notice'/.test(staff.src) && !/^\s*notice:/m.test(staff.src),
  staff.ok ? '' : staff.err)
const parentsHub = read('web-admin/src/views/hubs/ParentsHub.vue')
report('Web 通知页签不做 notice 权限判定',
  parentsHub.ok && !/perm:\s*'notice'/.test(parentsHub.src),
  parentsHub.ok ? '' : parentsHub.err)

if (mpIdx >= 0) {
  const workbench = read(path.join(mpRoot, 'miniprogram/utils/workbench.js'))
  const teachers = read(path.join(mpRoot, 'miniprogram/pages/admin-teachers/admin-teachers.js'))
  const manage = read(path.join(mpRoot, 'miniprogram/pages/notification-manage/notification-manage.js'))
  report('小程序不以 has/hasPerm(notice) 作为发布通知入口条件',
    workbench.ok && teachers.ok && manage.ok
      && !/has(?:Perm)?\(\s*'notice'\s*\)/.test(workbench.src)
      && !/has(?:Perm)?\(\s*'notice'\s*\)/.test(manage.src)
      && !/\{\s*key:\s*'notice'/.test(teachers.src),
    '发布通知为管理员专属，须按 role === admin 判定')
}

console.log(fail ? `\n权限契约校验失败：${fail} 处漂移` : '\n权限契约校验通过')
process.exit(fail ? 1 : 0)
