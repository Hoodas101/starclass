/**
 * verify-all 写入/删除型验收的公共安全闸门（纯函数 + 交互式拒绝输出）。
 *
 * 背景：旧闸门只在 NODE_ENV=production 时拦截；未设 NODE_ENV 但 DB_PATH 指向
 * 生产库时，verify-all 仍会写入测试数据并执行 data-hygiene --apply 物理清理。
 * 现在统一为「恒需显式确认 + 目标库路径分级确认」：
 *   · 任何执行都必须 VERIFY_DB_CONFIRM=1；
 *   · 目标库不像测试库（未设置 DB_PATH、或路径不含 tmp/test/fixture/sandbox 标记）
 *     时，还必须 VERIFY_DB_ALLOW_PRODUCTION=1。
 */
import path from 'node:path'

// 按路径「段」判定测试库，不能用子串匹配：/data/latest.db 含 "test" 却不是测试库。
const TEST_SEGMENT_RE = /^(tmp|private|test|tests|fixture|fixtures|sandbox|verify|verify-.*|.*-test|test-.*)$/i

export function evaluateVerifyGate(env = process.env, cwd = process.cwd()) {
  const confirmed = env.VERIFY_DB_CONFIRM === '1'
  const pathConfirmed = env.VERIFY_DB_ALLOW_PRODUCTION === '1'
  const explicitPath = typeof env.DB_PATH === 'string' && env.DB_PATH.trim() !== ''
  const dbPath = explicitPath
    ? path.resolve(env.DB_PATH)
    : path.join(cwd, 'backend/db/data.db')
  const productionEnv = env.NODE_ENV === 'production'
  const testLike = dbPath.split(/[\\/]/).some((seg) => TEST_SEGMENT_RE.test(seg))
  const productionLike = productionEnv || !testLike
  const blocked = !confirmed || (productionLike && !pathConfirmed)

  let reason = ''
  if (!confirmed) {
    reason = productionEnv
      ? 'NODE_ENV=production，且未显式确认目标库可被测试写入'
      : '本脚本会写入测试数据并物理删除残留，必须显式确认目标库'
  } else if (productionLike && !pathConfirmed) {
    reason = `目标库 ${dbPath} 未被识别为测试库（或 NODE_ENV=production），需二次确认`
  }

  return {
    confirmed, pathConfirmed, explicitPath, dbPath,
    productionEnv, testLike, productionLike, blocked, reason,
  }
}

/** 返回是否放行；不放行时打印精确原因与可执行命令。 */
export function enforceVerifyGate(env = process.env, cwd = process.cwd(), log = console.error) {
  const g = evaluateVerifyGate(env, cwd)
  if (!g.blocked) return g

  log('[Verify] 已拒绝执行：写入/删除型验收的安全闸门未通过。')
  log(`[Verify] 目标库：${g.dbPath}`)
  log(`[Verify] 原因：${g.reason}`)
  log('[Verify] 测试库：DB_PATH=/tmp/<name>.db VERIFY_DB_CONFIRM=1 npm run verify')
  log('[Verify] 生产/默认库：VERIFY_DB_CONFIRM=1 VERIFY_DB_ALLOW_PRODUCTION=1 npm run verify')
  return g
}
