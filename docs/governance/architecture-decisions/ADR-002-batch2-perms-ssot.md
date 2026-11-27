# ADR-002：批次 2 — 默认权限表归一与跨端契约门禁

- 日期：2026-11-28
- 状态：已接受
- 关联任务：G04 / G06（部分）

## 背景

默认权限表 `DEFAULT_PERMS` 在四处逐字重复：
1. `backend/utils/index.js:231`（后端鉴权权威，`resolvePerms` 实际使用）
2. `web-admin/src/composables/usePerm.js:7`（响应式权限）
3. `web-admin/src/utils/access.js:7`（非响应式路由守卫）
4. `miniprogram/app.js:128`（小程序冷启动兜底，独立仓）

四份当前内容一致，但仅靠注释"与后端一致"人工维系。历史已发生真实漂移（`coachstats` 曾遗漏、`dashboard/growth` 曾多出），后果是"看得见、点不进"的死链接。测试 `permission-keys-regression.cjs` 只校验后端强制，**不校验四份表一致性**。

## 关键权衡：为何不做运行时物理共享

三端运行时环境根本不同：后端 Node CommonJS、Web Vite ESM（@ alias）、小程序沙箱（禁止跨仓 require，且是独立 Git 仓、独立 CI）。强行让三端运行时 import 同一个文件，需要跨仓构建耦合与 Vite fs.allow 放宽，引入的复杂度高于它消除的。

依据"总复杂度最低"与"保留真实调用方"，采用**分层归一化**：

## 决策

### 1. Web 内部：真正删除重复（SSOT）

- `usePerm.js` 导出 `DEFAULT_PERMS`（作为 Web 侧唯一定义）。
- `access.js` 删除本地 `DEFAULT_PERMS` 常量，改为 `import { DEFAULT_PERMS } from '@/composables/usePerm'`。
- `access.js:3` 已 import `usePerm`，本次仅扩展该 import，不新增依赖边。
- 效果：Web 从 2 份降为 1 份；`access.js` 与 `usePerm.js` 的口径在语言层面强制一致。

### 2. 跨端：权威源 + 机器契约门禁（Enforceable Architecture）

- 确立后端 `backend/utils/index.js:231 DEFAULT_PERMS` 为**唯一权威源**（它是实际鉴权强制点）。
- 新增 `tools/check-perms-contract.mjs`：解析后端权威表，与 Web `usePerm.js`、小程序 `app.js` 的副本做**结构化深比较**（顺序无关、集合相等），任一漂移即非零退出。
- 门禁接入主仓 CI `architecture-gates` 作业（校验后端↔Web，两文件均在 main 仓）。
- 小程序副本位于独立仓，主仓 CI 无法读取；因此门禁脚本支持 `--with-miniprogram <path>` 可选参数，供小程序仓 CI 或有权限的本地巡检调用。主仓 CI 调用不含该参数。

### 3. 保持后端权威表不动

- 后端表已是 `resolvePerms` 的真实数据源，无需改动。改动它反而增加风险。

## 备选方案与否决理由

- **方案 A：三端运行时 import 同一 JSON** → 否决。跨仓构建耦合 + Vite fs 放宽 + 小程序沙箱限制，复杂度超过收益；违反"禁止为了形式统一牺牲可维护性"。
- **方案 B：只加门禁，不删 Web 重复** → 部分采纳。仅加门禁会保留两份 Web 副本，虽能防漂移但未消除重复实现；本次两者都做，先删除可删的，再对不可删的加门禁。
- **方案 C：把权限表下发为 API，前端运行时拉取** → 否决。引入网络依赖与启动时序问题（冷启动权限闪烁），且小程序已有 `refreshProfile` 链路，重复建设。

## 验证

- 判别性测试：临时修改 Web 或小程序副本中的一个权限键，门禁必须变红；恢复后变绿。
- 行为基线：后端 50/50、367 PASS；前端 27 PASS；build 通过（删除 access.js 副本后 import 路径需验证）。
- 门禁自身：无 `--with-miniprogram` 时校验 2 处；带参数时校验 3 处。

## Deletion Test

- `access.js` 的 import（替代本地常量）：删除它并恢复本地副本，重复实现回归 → 值得保留。
- `check-perms-contract.mjs`：删除它，跨端漂移只剩人工注释约束 → 值得保留（这是唯一机器约束）。
- 后端权威表：它是 `resolvePerms` 的实际输入，删除即破坏鉴权 → 必须保留。
