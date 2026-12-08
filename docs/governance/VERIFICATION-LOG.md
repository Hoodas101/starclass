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

## 2026-12-06 · Phase 1A 资金类性质测试反向验证

- `finance-consistency.property.cjs`：把 `contractLiability` 的减号改成加号 → **1 FAIL**（合同负债断言）。
- `membership-refund.property.cjs`：移除 `if (!hasPaidOrder) refundAmount = 0;` → **17 FAIL**（无收款卡出现退款）；正常路径 150/150，其中 paid 正退款 7 例，避免“全零退款”假绿。
- `refund-clamp.property.cjs`：同时移除 `refund.js` 与 `formula.js` 的双层夹取 → **15 FAIL**（公式退超净收）。
- 日志：`perf/phase1a-reverse-checks.txt`；每次反向改动后均已恢复，`git diff` 为空。
- 说明：`refund-clamp` 只移除单层夹取仍安全（防御性双层夹取）；必须两层同时移除才变红，这是预期行为。

## 2026-12-08 · Phase 1E 看板聚合（v1.0.11）

- 同环境 2,000 学员：`dashboard` 12.78ms → **7.86ms**（基线 15.12ms，约 1.9x）。
- `netRevenue` 9 次扫描 → 2 次；`salesRanking` 6 次扫描 → 1 次。
- 后端 **60/60 套件，367 PASS**；看板专项 29/29、指标一致性 24/24；前端 124 PASS + build。
- 数据：`perf/phase1e-api-*.json`；详见 `PHASE1E-DASHBOARD.md`。

## 2026-12-07 · Phase 1D 三条资金高风险

- 新增 3 个性质测试：`wxpay-callback`（120）、`order-race`（63）、`refund-concurrent`（126）；7 个性质测试共 671 断言。
- 全量：**60/60 套件，367 PASS / 0 FAIL / 0 WARN**。
- 反向验证：
  - 关闭微信回调金额不符校验 → **1 FAIL**；金额缺失另有 `Number.isFinite` 与「不等」双保险，关闭单一分支仍安全；
  - 移除支付原子认领谓词 → **1 FAIL**（静态锁）；
  - 移除取消原子认领谓词 → **21 FAIL**（paid + 卡残留）；
  - 移除退款累计上限 → **10 FAIL**（超退）；
  - 移除退款乐观锁谓词（保留占位符）→ **1 FAIL**（静态锁）。
- 日志：`perf/phase1d-reverse-checks.txt`；业务代码零改动，仅测试/台账/文档。

## 2026-12-06 · Phase 1B 性能对比

- 同环境基线：`3b1b8c1` 工作树，Node 22.23.4，2,000 学员 / 8,000 订单。
- `/api/students`：25.23ms → **5.33ms**（约 4.7x）。
- `/api/admin/dashboard`：15.12ms → **12.78ms**（约 1.18x）。
- 全量回归：**57/57 套件，367 PASS / 0 FAIL / 0 WARN**。
- 数据：`perf/phase1b-base-*.json`、`perf/phase1b-api-*.json`；详见 `PHASE1B-PERF.md`。

## 2026-12-06 · 跨端权限契约

- 工具：`tools/check-perms-contract.mjs --with-miniprogram <mp>`
- 正常：9/9 PASS。
- 说明：该工具为静态契约门禁；默认表任一端漂移即 exit 1（历史已在 CI 中验证）。

## 2026-12-06 · 死代码分析

- 工具：`tools/analyze-codebase.cjs`
- 结果：4 个导出模块 29 个导出中，死导出 0，仅内部使用 3。
- 说明：该结果**不是全仓死代码证明**；仅用于排除“明显可删”的假设，后续删除必须叠加运行时 tracing 与覆盖率。
