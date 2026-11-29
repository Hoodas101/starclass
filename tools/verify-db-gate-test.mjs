/**
 * GT-04 判别性回归：verify-all 安全闸门
 * 运行：node tools/verify-db-gate-test.mjs
 */
import { evaluateVerifyGate } from './verify-db-gate.mjs'

const CWD = '/repo/root'
let pass = 0, fail = 0
const rec = (name, ok, detail) => {
  if (ok) pass++; else fail++
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : '  -> ' + (detail || '')}`)
}
const gate = (env) => evaluateVerifyGate({ ...env }, CWD)

// 旧闸门在「未设 NODE_ENV + 指向生产库」时会放行；新闸门必须拒绝。
const prodLike = gate({ DB_PATH: '/data/data.db' })
rec('未确认的生产库被拒绝（旧实现会放行）', prodLike.blocked === true && /显式确认/.test(prodLike.reason), JSON.stringify(prodLike))

const defaultDb = gate({})
rec('未确认的默认库被拒绝', defaultDb.blocked === true && defaultDb.dbPath.endsWith('backend/db/data.db'), JSON.stringify(defaultDb))

const testNoConfirm = gate({ DB_PATH: '/tmp/verify.db', NODE_ENV: 'test' })
rec('未确认的测试库也被拒绝（恒需显式确认）', testNoConfirm.blocked === true, JSON.stringify(testNoConfirm))

const testOk = gate({ DB_PATH: '/tmp/verify.db', NODE_ENV: 'test', VERIFY_DB_CONFIRM: '1' })
rec('显式确认的测试库放行', testOk.blocked === false && testOk.testLike === true, JSON.stringify(testOk))

const misleading = gate({ DB_PATH: '/data/latest.db', VERIFY_DB_CONFIRM: '1' })
rec('路径子串 latest.db 不误判为测试库（按路径段判定）',
  misleading.productionLike === true && misleading.blocked === true, JSON.stringify(misleading))

const prodNeedPath = gate({ DB_PATH: '/data/data.db', VERIFY_DB_CONFIRM: '1' })
rec('生产库仅 VERIFY_DB_CONFIRM 仍被拒绝（需二次确认）', prodNeedPath.blocked === true && /二次确认/.test(prodNeedPath.reason), JSON.stringify(prodNeedPath))

const prodOk = gate({ DB_PATH: '/data/data.db', VERIFY_DB_CONFIRM: '1', VERIFY_DB_ALLOW_PRODUCTION: '1' })
rec('生产库双重确认后放行', prodOk.blocked === false && prodOk.productionLike === true, JSON.stringify(prodOk))

const prodEnvOk = gate({ DB_PATH: '/tmp/verify.db', NODE_ENV: 'production', VERIFY_DB_CONFIRM: '1', VERIFY_DB_ALLOW_PRODUCTION: '1' })
rec('NODE_ENV=production 即使指向 tmp 也需二次确认后放行', prodEnvOk.blocked === false && prodEnvOk.productionLike === true, JSON.stringify(prodEnvOk))

console.log(`\nverify-all 闸门回归：${fail ? fail + ' FAIL' : `${pass}/${pass} PASS`}`)
process.exit(fail ? 1 : 0)
