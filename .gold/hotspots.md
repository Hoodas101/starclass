# ROI 热点地图（gold 治理，2026-11-29）

> 目标仓库：`/Users/huanghoodas/edu-admin`（Web 主站），隔离 worktree：`gold/entropy-reduction`
> 说明：本仓已有成熟治理基线（`docs/governance/`，批次 1–16 + A01–A06 全部闭环）。本轮不重复已完成项，聚焦二次独立扫描新发现。

## 1. 高频变更 × 高复杂度区（90 天 git log）

| 文件 | 变更次数 | 规模 | 治理状态 |
|---|---|---|---|
| `backend/routes/admin.js` | 33 | 2248 行 | 权限判定/错误信封已归一；无新可执行项 |
| `backend/routes/students.js` | 32 | 1503 行 | `fileRowOf` 4 行重复属偶然重复，按铁律保留 |
| `backend/routes/orders.js` | 30 | 1471 行 | 同上 |
| `backend/routes/schedules.js` | 25 | 1934 行 | 含 1 处零引用导入（见队列 GOLD-01） |
| `backend/tests/run-all.cjs` | 34 | — | 52/52 套件，全绿 |
| `web-admin/src/views/students/index.vue` | 25 | — | 无新可执行项 |

## 2. 二次独立扫描新发现（低 ROI，纯清理）

| 项 | 位置 | 性质 | ROI |
|---|---|---|---|
| timezone 模块零引用 | `backend/utils/timezone.js` + `server.js:8` 陈旧注释 | 可证死代码 | 低 |
| getWeekDayDate 零消费 | `backend/utils/index.js:444,538` + `schedules.js:15` 未用导入 | 可证死代码 | 低 |
| 前端 3 个死导出 | `format.js:79,117`、`tableView.js:41` | 可证死代码 | 低 |

## 3. 明确排除（不纳入治理）

- `isUniqueViolation` 两处语义不同（checkin 多 PRIMARYKEY 分支）：合并改变幂等判据 → 禁区。
- `fileRowOf` 逐字重复仅 4 行：新建 util + 改 3 文件 ROI 倒挂 → 保留偶然重复。
- G09/G10/ G16：既有治理已主动放弃/延后（业务差异/低收益/前置等价矩阵未备）。
