# Phase 0 基线报告

- 基线提交：`81deabb`（main）
- 采集时间：2026-12-06
- 环境：macOS / Node v22.22.2 / 隔离种子库
- 目的：为“性能、删减、性质测试、不变量证明”提供可重复的验收起点；本报告不修改业务行为。

## 1. 代码规模

| 区域 | 文件类型 | LOC |
|---|---|---:|
| `backend/` | js/cjs/mjs | 40,928 |
| `web-admin/src/` | js/vue | 26,402 |
| `tools/` | js/cjs/mjs | 5,311 |
| **合计** | | **72,641** |

> 上表为基线提交 `81deabb` 的规模（与 `wc -l` 对齐）；Phase 0 新增基准/分析/性质测试后约 **73,080 行**（+439：tools +307、backend +132），业务源码未改。

- 业务源码文件：基线 282 个；Phase 0 后 285 个（排除 node_modules / dist）。
- 后端路由：224 个 `router.get/post/put/delete/patch`。
- 后端 DB 调用点：基线 1,800 处；Phase 0 加入性质测试后 1,801 处 `db.prepare/exec/transaction`（去注释后由 `tools/analyze-codebase.cjs` 统计）。
- 最大文件：`students/index.vue` 2,390 行；`settings/index.vue` 2,261 行；`backend/routes/admin.js` 2,248 行；`schedule/index.vue` 2,016 行；`backend/routes/schedules.js` 1,934 行。

## 2. 测试基线

| 层 | 结果 | 耗时 |
|---|---|---:|
| 后端全量 `backend/tests/run-all.cjs` | 基线 **53/53**；Phase 0 **54/54**；Phase 1A 追加 3 个性质测试后 **57/57**，full-system 汇总 367 PASS / 0 FAIL / 0 WARN | **22.04s**（基线） |
| 前端 `web-admin npm test` | 5 套件，**124 PASS + 导出面守卫 1 项** | 未单独计时 |
| 小程序离线门禁 | **5/5** | 未单独计时 |
| 前端构建 | `vite build` 通过 | **4.16s**（`real 4.74s`） |

前端产物：`dist` 约 **2.7 MB**；最大 chunk 为 `element-plus` 573 KB、`echarts` 510 KB、`xlsx` 488 KB。

性质测试（Phase 1A）：`backend/tests/property/` 下 4 个文件，覆盖 I-M1~I-M7 与退卡资金安全。
- `finance-net`：随机 seed 生成 10 组订单/退款，每组查询「合并区间 / 支付月 / 退款月」三次，共 30 个断言；
- 反向把 `netRevenue` 减 1 后 30/30 变红；`membership-refund` 移除无收款守卫后 17 FAIL；`refund-clamp` 双层夹取同时移除后 15 FAIL；
- 已注册进 `run-all.cjs`，后端套件从 53 增至 57。

## 3. API 基线（隔离库）

命令：`BENCH_SCALE=2000 BENCH_ITER=20 BENCH_OUT=perf/baseline-api-scale2000.json node tools/bench-api.cjs`

| 接口 | 种子库 p50 | 2,000 学员 / 8,000 订单 p50 | p95（规模库） |
|---|---:|---:|---:|
| `/api/health` | 0.32ms | 0.53ms | 4.83ms |
| `/api/students` | 1.68ms | **30.34ms** | 31.44ms |
| `/api/orders` | 0.55ms | 0.55ms | 0.97ms |
| `/api/schedules` | 0.49ms | 0.47ms | 0.85ms |
| `/api/classes` | 0.36ms | 0.35ms | 0.41ms |
| `/api/admin/dashboard` | 1.00ms | **18.22ms** | 19.17ms |
| `/api/finance/summary` | 0.41ms | 4.27ms | 4.72ms |
| `/api/settings` | 0.28ms | 0.28ms | 0.50ms |

完整数据：`perf/baseline-api-seed.json`、`perf/baseline-api-scale2000.json`。

## 4. 对四个目标的直接结论

### 4.1 “全局所有指标 100x”不可验收

- `/api/health` 的 p50 已低至 **0.32ms**，主要是 HTTP/fetch 传输与 Express 开销；100x 要求 **0.0032ms**，低于进程内函数调用与计时精度，物理上不可达。
- 规模库下 `/api/students` 30.34ms，100x 要求 0.30ms，同样低于健康检查的传输地板；`/api/admin/dashboard` 18.22ms → 0.18ms 亦不可达。
- 可行目标应改为“指定接口/指定 SQL 的 p95 或查询次数”：例如把 30ms 的列表查询降到 6–10ms（约 3–5x），把 N+1 聚合从 200 次查询降到 2 次（约 100x 的查询次数下降）。

### 4.2 “删除一半代码”当前没有证据支撑

- 在 4 个明确导出模块（`backend/utils/index.js`、`web-admin/src/utils/format.js`、`tableView.js`、`constants/perms.js`）的 **29 个导出**中，**真正零引用导出 0 个**；仅 3 个“仅内部使用”导出（`CARD_NO_EXPIRY_TS`、`isCardNoExpiry`、`SYSTEM_VIEWS`），最多去掉 `export` 关键字，不能删实现。该结论**不覆盖全仓所有导出**，全仓死代码仍需 AST/运行时 tracing。
- 72,641 行中要删 36,000+ 行，必须有运行时 tracing、覆盖率与等价性测试；当前 54 个后端套件、5 个前端测试套件不足以证明 50% 删除安全。
- 首轮合理目标：可证死代码、重复实现、过期脚本/文档，目标 **10–20%**，每批独立 revert。

### 4.3 “每个历史 bug 转性质测试”需要台账，不可声称已完成

- 审计台账可解析出 **81 条**历史缺陷（78 个唯一编号标签，3 组编号跨轮复用）；按关键词粗分类：资金 10、幂等/并发 9、权限 9、排课/容量 5、考勤/扣课 5、时间 2、生命周期 1、积分 1、待分类 39。
- Phase 1A 已映射 4 条（2 covered / 2 partial），其余 77 条仍为 `unmapped`。不能把“已有回归断言”等同于“性质测试”。

### 4.4 “全量形式证明”当前技术栈不可行

- 没有形式化规约、状态机模型或细化关系；JS 动态类型 + SQLite 触发器/约束 + Express 中间件使全量证明成本极高。
- 可行路径：对 3 个关键域（退款/合同负债、权限吊销、卡状态）做 TLA+/Alloy 模型检查；其余用属性测试 + 反例搜索覆盖。

## 5. 复现命令

```bash
node backend/tests/run-all.cjs
cd web-admin && npm test && npm run build
BENCH_ITER=30 BENCH_OUT=perf/baseline-api-seed.json node tools/bench-api.cjs
BENCH_SCALE=2000 BENCH_ITER=20 BENCH_OUT=perf/baseline-api-scale2000.json node tools/bench-api.cjs
node tools/analyze-codebase.cjs
PROP_SEED=20261205 node backend/tests/property/finance-net.property.cjs
```

## 6. 已知限制

- API 基线使用合成数据，不代表生产数据分布；只用于相对比较。
- 前端测试无覆盖率工具；后端覆盖率尚未接入。
- 同名函数分析仅是同名候选，不等于同实现，未用于删减决策。
- 历史缺陷台账来自审计文档表格，后续 CHANGELOG 条目尚未逐条并入。
