# Phase 1D 三条资金高风险

- 基线：`19c38d5`（Phase 1C 完成）
- 目标：补 P1-A2（微信回调）、P0-3（取消/支付竞态）、并发退款三条资金高风险。
- 原则：先写判别性测试，再决定是否需要改业务代码；本轮三条现状均已具备守卫，**未改业务逻辑**。

## 1. P1-A2 微信回调金额与终态

测试：`backend/tests/property/wxpay-callback.property.cjs`（120 断言）

覆盖：
- 金额正确 + pending → paid，支付流水 success；
- 金额缺失/不符 → 400，订单仍 pending，流水仍 pending；
- 已 paid/refunded/cancelled 的订单收到迟到回调 → 状态与流水均不变，不得翻回 paid。

现有守卫：
- `verifyNotify` fail-closed；
- 回调金额必须等于 `payable_amount × 100`；
- `UPDATE ... WHERE status='pending'` 原子认领；
- payments 同样只更新 pending 流水。

反向验证：关闭金额校验 → **1 FAIL**。

## 2. P0-3 订单取消/支付竞态

测试：`backend/tests/property/order-race.property.cjs`（63 断言）

覆盖：
- 同一 pending 订单按「先支付后取消」「先取消后支付」两种顺序交错调用；
- 最终状态只能是 `cancelled` 或 `refunded`；
- 不得出现 active/paused 卡残留；剩余课时必须为 0；
- 已支付后取消必须全额退款（`refunded_amount = payable`、payment=refunded）。

现有守卫：
- 支付：`UPDATE ... WHERE status='pending'` 原子认领；
- 取消：事务内重读 `fresh`，再按 `status=fresh.status` 原子认领；已支付则走全额退款与权益回收。

反向验证：移除支付原子认领谓词 → **1 FAIL**（静态锁）；移除取消原子认领谓词 → **21 FAIL**（出现 paid + 卡残留）。

限制：单进程内 better-sqlite3 同步事务天然串行，行为测试无法稳定复现「两个请求都读到 pending」的真实窗口；因此测试同时静态锁住原子认领谓词。真实多进程竞态仍建议在预发环境用压测验证。

## 3. 并发/连续退款

测试：`backend/tests/property/refund-concurrent.property.cjs`（126 断言）

覆盖：
- 每单 2–4 笔退款尝试，金额随机；
- 成功响应金额之和必须等于最终 `refunded_amount`；
- 累计退款不得超过 `payable_amount`；
- 全退才置 `refunded`，部分退款保持 `paid`；
- 有退款则 `last_refunded_at > 0`；
- 至少一笔成功（防全失败假绿）。

现有守卫：
- 累计上限：`newRefunded > paidAmount` 拒绝；
- 乐观锁：`WHERE id=? AND COALESCE(refunded_amount,0)=?`；
- 终态按金额判定，不按旧 status。

反向验证：
- 移除累计上限 → **10 FAIL**（出现超退）；
- 移除乐观锁谓词（保留占位符）→ **1 FAIL**（静态锁）；单进程顺序调用无法制造「两请求都读到旧值」窗口，行为反向不成立，故不宣称行为级证据。

限制：同 P0-3，单进程顺序调用无法稳定制造「两个请求都读到旧 refunded_amount」的窗口；乐观锁谓词用静态锁守住。真实多进程并发仍需预发压测。

## 4. 验证

- `node backend/tests/run-all.cjs` → **60/60 套件，367 PASS / 0 FAIL / 0 WARN**。
- 7 个性质测试共 **671 个断言**（30+2+180+150+120+63+126）。
- 反向日志：`perf/phase1d-reverse-checks.txt`。
- 业务代码零改动；本轮只新增测试与台账/文档。

## 5. 剩余风险

- P1-A2 的真实微信平台证书验签仍未接入（`verifyNotify` 当前 fail-closed），上线前必须完成 SDK 验签。
- P0-3/并发退款的多进程真实竞态未做压测；当前依赖 SQLite 原子更新 + 乐观锁。
- 退款回调/取消路径的卡权益回收仍以 `order_id` 关联为前提；历史脏数据（卡未关联订单）需巡检。
