# Phase 1B 性能热点优化

- 基线提交：`3b1b8c1`（Phase 1A）
- 目标：在不改变 API 契约与业务口径的前提下，降低成员列表与看板的数据库开销。
- 方法：先固定 workload（`tools/bench-api.cjs`），再用 `EXPLAIN QUERY PLAN` 定位，最后做最小改动并全量回归。

## 1. 热点定位

`GET /api/students` 每行有 **18 个相关子查询**（会员卡聚合、订单累计、家长、最近签到、报名项目）。在 2,000 学员合成库上：

- SQL 层单次查询约 **22ms**；
- 其中 `enrollments` 子查询因只有 `status` 单列索引，每行都要扫全部 active 报名；
- `parent_bindings`、`attendances`、`member_cards` 的排序/聚合也存在临时 B-Tree。

看板 `GET /api/admin/dashboard` 的 `netRevenue()` 每次调用扫两遍 `orders`（收入段 + 退款段），一次看板请求调用 8 次，共 16 次扫描。

## 2. 改动

### 2.1 迁移 043：复合索引

`backend/migrations/043_member_list_perf_indexes.js`

| 索引 | 覆盖查询 |
|---|---|
| `member_cards(student_id, status, expires_at)` | active 卡 MIN/MAX/SUM、到期排序 |
| `enrollments(student_id, status, created_at)` | 报名项目 `ORDER BY created_at DESC LIMIT 1` |
| `parent_bindings(student_id, is_main DESC, id)` | 主家长 `ORDER BY is_main DESC, id LIMIT 1` |
| `attendances(student_id, checkin_time)` | `MAX(checkin_time)` |
| `orders(student_id, status, payable_amount, paid_at)` | 累计消费/笔数/最近购买 |

全部 `IF NOT EXISTS`，只增索引，不改数据与查询语义。

### 2.2 `netRevenue()` 合并为一次条件聚合

`backend/routes/admin.js`：原实现两次 `SELECT`（收入、退款），改为一次 `SUM(CASE WHEN ...)` + `COUNT(CASE WHEN ...)`。口径保持：

- 收入按 `paid_at` 半开区间 `[from, to)`；
- 退款按 `REFUND_TS_SQL` 且 `refunded_amount > 0`；
- `count` 仍只统计收入段订单。

## 3. 结果（隔离合成库，2,000 学员 / 8,000 订单）

| 接口 | 优化前 p50 | 优化后 p50 | 变化 |
|---|---:|---:|---:|
| `/api/students` | 30.34ms | **5.45ms** | **约 5.6x** |
| `/api/admin/dashboard` | 18.22ms | **12.74ms** | **约 1.43x** |
| `/api/finance/summary` | 4.27ms | 3.54ms | 约 1.2x |
| `/api/orders` | 0.55ms | 0.48ms | 基本持平 |
| `/api/health` | 0.53ms | 0.33ms | 传输噪声 |

种子库（非规模库）：

| 接口 | 优化前 p50 | 优化后 p50 |
|---|---:|---:|
| `/api/students` | 1.68ms | **0.74ms** |
| `/api/admin/dashboard` | 1.00ms | **0.78ms** |

完整数据：`perf/phase1b-api-seed.json`、`perf/phase1b-api-scale2000.json`；优化前：`perf/baseline-api-*.json`。

## 4. 验证

- `node backend/tests/run-all.cjs` → **57/57 套件，367 PASS / 0 FAIL / 0 WARN**。
- 迁移在全新隔离库上自动执行，未出现 schema 冲突。
- `netRevenue` 口径由既有 dashboard/charts/metrics/round6 套件覆盖；全量回归通过。

## 5. 回滚

- 索引：`DROP INDEX idx_member_cards_student_status_expires` 等 5 个索引（不丢数据）。
- `netRevenue`：`git revert` 本工单 commit；恢复两次查询的旧实现。
- 性能回滚后 `students` 会回到约 30ms（2,000 学员）。

## 6. 限制与下一步

- 合成数据不代表生产分布；5.6x 是相对基线，不是生产 SLA 承诺。
- 看板仍有 12.74ms，主要成本是 8 次 `netRevenue` + 3 次 `salesRanking` 的多次范围扫描；下一步可合并为单次多区间聚合，或按请求缓存。
- 未对前端 bundle 做优化；`element-plus` 573KB / `echarts` 510KB / `xlsx` 488KB 仍是首屏主要体积。
