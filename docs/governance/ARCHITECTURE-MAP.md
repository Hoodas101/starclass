# 架构地图（治理基线快照）

> 基线版本：`c767181`（2026-11-28）。本文件记录治理起点的客观事实，不随重构改写；每批 ADR 记录偏离与决策。
> 调研方式：四路只读 agent 并行审查 + 人工核验关键发现。所有结论均引用 `文件:行号`，可复现。
>
> **当前状态入口**：本文是起点快照，第 3/4/5/7 节列出的缺口已在后续批次闭环或显式裁决，请以
> `PROGRESS.md`、`GOVERNANCE-BACKLOG.md` 与 ADR-001~014 为准。要点：notice 幽灵键按管理员专属收敛（ADR-010）、
> api/modules 已按域拆分（ADR-012）、错误信封归一到 fail 唯一构造器（ADR-011）、A01 六项口径已裁决（ADR-014）。

## 1. 系统边界与技术栈

| 边界 | 技术栈 | 规模 | 位置 |
|---|---|---|---|
| 后端服务 | Express + better-sqlite3 | 107 个 JS / 28,419 行 | `backend/` |
| Web 管理端 | Vue3 + Vite + Element Plus | 60 个 JS/Vue / 26,380 行 | `web-admin/src/` |
| 小程序端 | 微信原生 | 独立仓库 | `Hoodas101/edu-admin-miniprogram` |
| 工具链 | Node 脚本 + shell + GitHub Actions | 33 个 tools 文件 | `tools/`, `.github/workflows/` |

## 2. 依赖方向与成环点

**后端**：`routes → db/utils`（23/23 直连），`utils → db` 与 `db → utils` 双向（靠 `utils/index.js:173,195,217,261,281,476` 懒加载规避，属隐性架构债）；`route → route` 两处（`wxpay.js:14→orders`、`checkin.js:30→leave`）。无 `utils→routes`。

**前端**：`views → api/modules → request` 为主流。确认成环：`utils/access.js:3 → composables/usePerm.js:2 → store/user.js:3 → api/request.js:6 → router/index.js:3 → utils/access.js`。`utils` 反向依赖 `store/composable` 是根因。

## 3. 重复实现清单（同一语义多套实现）

### 后端
| 语义 | 权威实现 | 平行实现 | 风险 |
|---|---|---|---|
| 权限判定 | `utils/index.js:168,189,212` + `middleware/authz.js:35` | settings.js:51-70、payroll.js:31-37、membership.js:101-107、orders.js:78-84、followups.js:31-35、messages.js:31/236/267、admin.js:119-123、schedules.js:1223/1288 | 高（安全） |
| 响应包装 | `utils/index.js:139 fail` | `utils/index.js:310 safeFail`（函数体完全相同，424/459 次调用） | 低 |
| 分页解析 | `utils/index.js:456` | trial.js:159-160、leave.js:310-311、makeup.js:276-277、checkin.js:773-774、feedback.js:66-67、admin.js:2167-2169、messages.js:478-479、membership.js:1288-1289（上限 100/50/500 冲突） | 中 |
| 日期口径 | `utils/index.js:327` | server.js:423、db/seed.js:43、admin.js:2235（UTC/toISOString 混用） | 中 |
| 消息已读 | `messages.js:298-312`（POST，含广播） | `messages.js:458-468`（PUT，漏广播） | 高（数据不一致） |
| 错误处理 | `server.js:334` 框架级 | 227 处 `res.status(500).json` 散于 23 文件 | 高但改动风险高 |

### 前端
| 语义 | 权威实现 | 平行实现 | 风险 |
|---|---|---|---|
| 权限判定 | `composables/usePerm.js` | 6+ 处内联 `isAdmin`（trial:257、schedule:567、settings:879、coach-stats:318、orders:520、students:697），来源三种 | 高 |
| 默认权限表 | 应有唯一来源 | `usePerm.js:7-10`、`utils/access.js:7-10` 双份；后端 `utils/index.js:231-235`；小程序 `app.js:128-131` 共四份 | 高（跨端不同步） |
| 金额格式 | `utils/format.js:67` | dashboard.vue:409 本地 `formatMoney`（无¥/无小数）+ 10+ 处裸 `toLocaleString` | 中 |
| 日期格式 | `utils/format.js:110,124` | 8+ 处内联拼装（attendance-records:196、notifications:381、growth:1392、points:428、finance:278 等） | 中 |
| 状态文本 | 应集中定义 | 10+ view 各自 `statusTextMap`（orders:859、students:1112、leave:221 等） | 中 |
| 手机号校验 | 应唯一 | `/^1\d{10}$/`（login:146、profile:145）vs `/^1[3-9]\d{9}$/`（students:1459、staff:360、growth:746） | 中（校验不一致） |
| CSV 导出 | `utils/csv.js` | orders.vue:1241-1260、attendance-records.vue:347-352 手写 | 中 |
| API 封装 | `api/modules/index.js`（160+ 导出单层文件） | settings.vue:833,965,1270 直接 request；store/user.js:3,32,85 重复 login/getProfile | 中 |

### 跨端（三仓）
| 语义 | 不一致点 | 风险 |
|---|---|---|
| 权限键全集 | 幽灵键 `notice`：小程序 `workbench.js:69` 使用，但四份默认表均无此键 → coach/sales 永远看不到"发布通知" | 功能不可用 |
| 订单状态 | 小程序 `order/order.js:113` 有幽灵 `refunding`；`paid` 三处三种标签（已完成/已支付/已收款） | 显示不一致 |
| 请假状态 | Web `leave/index.vue:221` 与小程序 `admin-leave.js:8-12` 均缺 `cancelled` | 状态丢失 |
| 积分类型 | 小程序 `points-log.js:65` 仅二值，refund/checkin 被误标"积分消耗" | 数据误读 |

## 4. 配置多源

| 配置项 | 冲突/缺口 | 位置 |
|---|---|---|
| `RATE_MAX` | `.env.example:69=500` vs `server.js:122=600` vs 部署说明=600 | 部署误配 |
| `FORCE_PASSWORD_CHANGE` | 代码默认开启（`security.js:38`），4 处使用，但 `.env.example` 与文档均无条目 | 文档缺口 |
| `DATE_TWO_DIGIT_CENTURY` | `utils/index.js:401` 默认 auto，文档未提 | 文档缺口 |
| `STAFF_DEFAULT_PASSWORD` | `.env.example:40-41` 称默认 123456，实际生产随机 10 位（`server.js:355-362`） | 表述错误 |
| `ENABLE_HSTS`/`ENABLE_JOB_WORKER`/`SEED_DEMO_DATA` | 代码使用但未进 `.env.example` | 文档缺口 |

## 5. 工具链与防回归现状

- **测试**：后端 49 套件 / 367 断言（`run-all.cjs:40-90` 登记）；前端 3 套件 / 26 断言（`web-admin/package.json:9`），但 CI `ci.yml:75-81` 只跑 build，注释称"前端零测试"—— 26 个守卫实际空跑。
- **CI**：`.github/workflows/ci.yml` 7 个作业；`architecture-gates` 仅禁 4 个权限函数重复定义与路由 DDL。
- **缺口**：权限契约双份无深比较；状态枚举无集中；API 契约三套（后端路由权威 / Web api/modules / 小程序字段测试）无 CI 同步；`refund-simple-check.js` 未登记进 SUITES（静默不跑）；数据巡检 `--strict` 无流水线调用。
- **破坏性工具**：`tools/api-edge-test.mjs:8` 在顶层对真实 `backend/db/data.db` 执行 UPDATE/DELETE，作为"测试工具"具有破坏性副作用。

## 6. 治理优先级（按 安全 × 复杂度消除 × 影响面）

| 优先级 | 治理点 | 类型 |
|---|---|---|
| P0 | `api-edge-test.mjs` 阻断真实库改写 | 安全 |
| P0 | CI 接入前端 26 个静态守卫 | Enforceable |
| P0 | 删除 `messages.js:458-468` 残缺已读端点（行为漂移） | Canonical |
| P1 | `DEFAULT_PERMS` 四份归一为单一权威源 + 跨端契约门禁 | SSOT |
| P1 | 后端权限判定 8 处内联收敛到 utils 权威函数 | Canonical |
| P1 | 前端 6 处内联 `isAdmin` 收敛到 `usePerm` | Canonical |
| P1 | 切断前端 `utils→store` 循环依赖 | Low Coupling |
| P2 | `fail/safeFail` 合一、分页/日期/金额口径归一 | Canonical |
| P2 | 幽灵状态与跨端枚举对齐（notice/refunding/cancelled/积分类型） | SSOT |
| P2 | 配置多源修复（RATE_MAX + .env.example 补全） | SSOT |
| P3 | 227 处错误处理集中化（影响面大，需分路由渐进） | Deep Modules |

## 7. 待用户裁决（记录但不阻塞其他任务）

- 会计口径 6 项（U5/U10/U12/U13/U14/U15）：属机构政策，非架构问题，不在本治理范围。
- 小程序幽灵键 `notice` 的语义：可能需新增"发布通知"权限键并授予 coach，属产品决策 → 记录待确认，先保证三端默认表一致（不新增授予）。
- 227 处错误处理集中化的破坏性：需评估是否改变对外错误响应体格式，属破坏性迁移 → 记录待确认，先做等价归一部分。
