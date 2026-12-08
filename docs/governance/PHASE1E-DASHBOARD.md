# Phase 1E 看板聚合优化（v1.0.11）

- 基线：`79912b9`（Phase 1D）
- 目标：继续降低 `GET /api/admin/dashboard` 的数据库扫描次数，不改变任何返回字段与口径。
- 方法：把多次 `netRevenue` / `salesRanking` 调用合并为条件聚合，一次扫描算多区间。

## 1. 优化内容

### 1.1 `netRevenueBatch`

看板原有 9 次 `netRevenue`（8 个通用区间 + 1 个 1v1 区间），每次扫一遍 `orders`。
新增 `netRevenueBatch(ranges, extraSql, params)`：

- 8 个通用区间合并为一条 `SUM(CASE WHEN ...)` / `COUNT(CASE WHEN ...)` 查询；
- 1v1 区间仍单独调用 `netRevenue`（额外 `is_1v1=1` 谓词）；
- 总扫描次数从 **9 次降到 2 次**；
- 口径保持：收入 `paid_at` 半开区间、退款 `REFUND_TS_SQL`、count 只数收入段。

### 1.2 `salesRankingBatch`

原有 3 次 `salesRanking`（月/周/年），每次 2 条查询（收入段 + 退款段），共 6 次扫描。
新增 `salesRankingBatch(ranges, extraSql, params)`：

- 一次 `GROUP BY COALESCE(TRIM(salesperson), '')` 同时算三档区间；
- 空签单人保留为「未分配」桶；
- 总扫描次数从 **6 次降到 1 次**。

`netRevenue` / `salesRanking` 保留为单区间包装，供非看板调用方使用。

## 2. 结果（同环境，2,000 学员 / 8,000 订单）

| 接口 | Phase 1B | Phase 1E | 相对基线 |
|---|---:|---:|---:|
| `/api/admin/dashboard` | 12.78ms | **7.86ms** | 15.12ms → 7.86ms（约 1.9x） |
| `/api/students` | 5.33ms | 5.53ms | 25.23ms → 5.53ms（约 4.6x） |
| `/api/finance/summary` | 3.57ms | 3.61ms | 基本持平 |

种子库：`dashboard` 0.77ms → **0.71ms**。

数据：`perf/phase1e-api-seed.json`、`perf/phase1e-api-scale2000.json`；对比基线 `perf/phase1b-base-*.json`。

## 3. 验证

- 后端：**60/60 套件，367 PASS / 0 FAIL / 0 WARN**。
- 看板专项：`dashboard-charts-regression` 29/29、`metrics-consistency-regression` 24/24。
- 前端：124 PASS + 导出面守卫，`build` 通过（3.96s）。
- 版本：`package.json`、`web-admin/package.json`、`web-admin/package-lock.json` 升至 **1.0.11**。
- 等价性：同一 800 单隔离库，旧实现（`79912b9`）与新实现 dashboard JSON **深度相等**；证据 `perf/phase1e-dashboard-equivalence.txt`。

## 4. 回滚

`git revert` 本工单 commit 即可恢复逐区间调用；无数据库、无迁移、无配置变更。

## 5. 限制

- 合成数据不代表生产分布；1.9x 是相对同环境基线，不是生产 SLA。
- 看板仍有约 7.86ms，主要成本转为 2 次订单聚合 + 其他统计查询；继续优化需做请求级缓存或多指标合并。
- `salesRankingBatch` 仍取每档 Top 10，排序在 JS 内完成；签单人数很多时可考虑 SQL 窗口函数。
