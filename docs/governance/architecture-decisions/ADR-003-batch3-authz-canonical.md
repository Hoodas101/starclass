# ADR-003：批次 3 — 等价权限判定收敛（非等价业务谓词保留）

- 日期：2026-11-28
- 状态：已接受
- 关联任务：G05（部分）

## 背景

架构地图列出 8 处"内联权限判定"疑似重复。逐一核实语义后发现，它们并非同类，不可一刀切替换：

| 位置 | 实现 | 与权威函数关系 | 决策 |
|---|---|---|---|
| `payroll.js:31 isAdmin(req)` | 查库判 role==='admin' | 与 `isAdminReq` 等价（仅少 try/catch） | **替换** |
| `messages.js:236,267` | `req.userRole==='admin' || (u && u.role==='admin')` | 与 `isAdminReq` 字节级等价，u 替换后孤立 | **替换** |
| `schedules.js:1223,1288` | 同上 | 同上 | **替换** |
| `orders.js:78 isStaffCollector` | admin 或 sales | 语义不同（`isStaffReq` 含 coach）；内部已复用 `isAdminReq` | 保留（业务谓词） |
| `followups.js:31 canFollowUp` | coach 或 growth/sales 权限 | 业务专属；内部已复用 `hasPerm` | 保留（业务谓词） |
| `messages.js:31,109,160,196` | 基于已查到的 user 对象判 admin | 等价，但 user 已查出；改 `isAdminReq` 会引入重复查库 | 保留（性能考量） |
| `schedules.js:1052,1259` | 角色过滤数据范围 | 业务数据范围语义，非鉴权 | 保留 |

## 决策

仅替换**确定性等价且无副作用**的 5 处：
1. 删除 `payroll.js` 的 `isAdmin` 函数，全部调用点改 `isAdminReq`（从 utils 引入）。
2. `messages.js:236,267` 与 `schedules.js:1223,1288` 的 `u` 查询 + 内联判定，改为 `if (!isAdminReq(req))`，删除孤立的 `u`/`openid` 变量（schedules:1288 的 `openid` 因 401 检查保留）。

## 关键权衡：为何不全量统一

- **禁止合并语义不同的概念**：`isStaffCollector`（admin/sales）与 `isStaffReq`（admin/coach/sales）角色集不同，强行统一会扩大授权面 → 安全风险。
- **避免 N+1 查询**：messages 4 处已持有 user 对象，改用 `isAdminReq(req)` 会二次查库；在消息列表等高频接口上是无谓开销。
- **Deletion Test**：被保留的业务谓词删除后复杂性会扩散到调用方（需内联复杂角色逻辑），因此它们封装了真实复杂性，值得保留。

## 防回归

CI 现有门禁已禁止在 routes/utils 重复定义 `isAdminReq/isStaffReq/isCoachReq/canViewStudentData`。本批新增等价变体检测：禁止 `req.userRole === 'admin' || (u && u.role === 'admin')` 这一特定冗余模式（注释行不计）。

## 验证

- 后端 50/50、367 PASS（含 batch7 安全守卫、permission-keys、order-ownership）。
- 语义等价性：被替换点原有测试全部覆盖；替换后行为不变。

## Deletion Test

- 5 处替换本身是"删除重复实现"，无新增抽象。
- 新 CI 门禁：删除后该冗余模式可再次扩散 → 值得保留。
