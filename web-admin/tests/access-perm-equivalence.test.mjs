/**
 * 权限判定单一实现验证：hasPageAccess（纯函数）与 usePageAccess（响应式封装）
 * 对同一 meta 必须返回一致结果。
 *
 * 这是批次7 解耦的核心保证：usePageAccess 复用 hasPageAccess，
 * 若有人再次复制判定逻辑导致两份漂移，本测试变红。
 *
 * 运行：node tests/access-perm-equivalence.test.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8')

let pass = 0, fail = 0
const rec = (name, ok, detail) => {
  if (ok) pass++; else fail++
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : '  -> ' + (detail || '')}`)
}

const accessSrc = read('utils/access.js')
const usePermSrc = read('composables/usePerm.js')
const constSrc = read('constants/perms.js')

// 1) 结构保证：usePageAccess 必须调用 hasPageAccess，不得内联判定规则
rec('usePageAccess 调用 hasPageAccess(role.value, perms.value, meta)',
  /hasPageAccess\(role\.value,\s*perms\.value,\s*meta\)/.test(usePermSrc),
  '若改为内联判定，两份逻辑会随需求多次改漏')

// 2) 两份源码中判定表达式只出现一次（在 access.js 的 hasPageAccess 内）
const ruleMarkers = ['hasRoleRule', 'hasSinglePermRule', 'hasAnyPermRule', "role === 'admin'"]
for (const marker of ruleMarkers) {
  const inAccess = (accessSrc.match(new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length
  const inUsePerm = (usePermSrc.match(new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length
  // role === 'admin' 在 usePerm.has 中合法出现一次；其余规则标记不得出现在 usePerm
  const allowed = marker === "role === 'admin'" ? 1 : 0
  rec(`判定标记 "${marker}" 未在 usePerm.js 重复实现`,
    inUsePerm <= allowed,
    `access=${inAccess} usePerm=${inUsePerm}`)
}

// 3) 默认表三端一致（constants 与后端权威由 check-perms-contract 覆盖，这里校验前端消费方都从 constants 导入）
rec('access.js 从 constants/perms 导入 DEFAULT_PERMS',
  /import\s*\{[^}]*DEFAULT_PERMS[^}]*\}\s*from\s*'@\/constants\/perms'/.test(accessSrc))
rec('usePerm.js 从 constants/perms 导入并 re-export',
  /import\s*\{[^}]*DEFAULT_PERMS[^}]*\}\s*from\s*'@\/constants\/perms'/.test(usePermSrc)
    && /export\s*\{\s*DEFAULT_PERMS\s*\}/.test(usePermSrc))

console.log(`\n结果汇总：PASS ${pass}  FAIL ${fail}`)
process.exit(fail ? 1 : 0)
