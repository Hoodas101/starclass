# 判别性验证日志

记录“移除守卫/修复后测试必须变红”的证据，避免只有结论没有证据。

## 2026-12-06 · Phase 0 全量回归

- 后端：`node backend/tests/run-all.cjs` → **54/54 套件通过**，full-system 汇总 **367 PASS / 0 FAIL / 0 WARN**。
- 前端：`cd web-admin && npm test` → **62 + 16 + 39 + 7 = 124 PASS**，导出面守卫 1 项通过；`npm run build` 通过（4.16s）。
- 小程序：`node tools/run-offline-gates.mjs` → **5/5 通过**。
- 说明：以上为 Phase 0 交付时的实际运行结果；后续改动需重跑。

## 2026-12-06 · 性质测试 001 财务净额/退款归属

- 测试：`backend/tests/property/finance-net.property.cjs`
- 正常命令：`PROP_SEED=20261205 node tests/property/finance-net.property.cjs` → **30/30 PASS**
- 反向改动：`backend/routes/finance.js` 的 `netRevenue` 临时减 1
- 反向命令：同上
- 反向结果：**30 FAIL**，日志见 `perf/property-reverse-check.txt`
- 恢复：`cp /tmp/phase0-finance3.bak backend/routes/finance.js`，`git diff` 为空
- 结论：该性质测试对净额恒等式与退款归属月具备判别性。

## 2026-12-06 · 跨端权限契约

- 工具：`tools/check-perms-contract.mjs --with-miniprogram <mp>`
- 正常：9/9 PASS。
- 说明：该工具为静态契约门禁；默认表任一端漂移即 exit 1（历史已在 CI 中验证）。

## 2026-12-06 · 死代码分析

- 工具：`tools/analyze-codebase.cjs`
- 结果：4 个导出模块 29 个导出中，死导出 0，仅内部使用 3。
- 说明：该结果**不是全仓死代码证明**；仅用于排除“明显可删”的假设，后续删除必须叠加运行时 tracing 与覆盖率。
