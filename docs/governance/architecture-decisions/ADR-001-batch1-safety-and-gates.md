# ADR-001：批次 1 — 安全阻断、CI 门禁接线、测试登记完整性

- 日期：2026-11-28
- 状态：已接受
- 关联任务：G01 / G02 / G13

## 背景

基线调研发现三处"规范与事实脱节"：

1. `tools/api-edge-test.mjs:9` 在模块顶层（任何断言之前）无条件对 `backend/db/data.db` 执行 UPDATE + DELETE，直接改写真实积分数据。工具无自动调用方，属手动边界审计工具，但其破坏性副作用无显式声明、无确认机制。
2. `.github/workflows/ci.yml:75-83` 的 `web-build` 作业注释称"前端零测试"，但 `web-admin/package.json:9` 已定义 3 个测试脚本、`web-admin/tests/static-checks.test.mjs` 已含 9 组 26 个静态守卫。守卫实际从未进 CI，形同虚设。
3. `backend/tests/refund-simple-check.js` 是完整的事务回滚式退费口径回归，但未登记进 `run-all.cjs` 的 SUITES，静默不执行。

## 决策

### G01：破坏性工具改为显式 opt-in，默认只读拒绝

- 保留工具的全部测试能力（它确实需要在真实库上验证签到/请假等流程，改为纯只读会破坏真实调用方）。
- 在顶层写库之前加入守卫：仅当环境变量 `EDGE_TEST_ALLOW_MUTATE=1` 时才允许执行写操作；否则打印明确说明并 `exit(2)`。
- 理由：符合"保留有真实调用方的兼容能力"与"Enforceable Architecture"——误运行不再改库，有意运行仍可用。

### G02：CI 接线前端测试

- 在 `web-build` 作业中，`npm ci` 之后、`npm run build` 之前插入 `npm test`（working-directory: web-admin）。
- 同步修正注释：删除"前端零测试"的错误陈述，改为如实描述现有 3 套件。
- 理由：让已存在的 26 个守卫成为真实门禁；这是零新增代码的纯接线。

### G13：补齐测试登记

- 将 `refund-simple-check.js` 登记进 `run-all.cjs` SUITES（放在 `full-system.test.js` 之前）。
- 理由：该套件事务回滚、不污染数据，符合登记条件；此前登记的完整性缺口导致它静默不跑。

## 备选方案与否决理由

- **G01 备选：把脚本全部改为只读** → 否决。脚本的签到/请假/解绑测试依赖写库；纯只读会让工具丧失核心能力，违反"保留真实调用方"。
- **G02 备选：新建独立 CI 作业** → 否决。无需新增作业，`web-build` 已有 npm ci 上下文，接线成本最低。
- **G13 备选：删除该套件** → 否决。它有独特价值（退费计算口径 dual-mode 回归），且事务安全。

## 验证

- 行为基线：后端 49 套件 367 PASS、前端 26 PASS、build 通过（改动前后一致）。
- G01：`node tools/api-edge-test.mjs` 无 opt-in 时应 exit(2) 且零数据库写入；带 `EDGE_TEST_ALLOW_MUTATE=1` 时保持原行为。
- G02：CI YAML 语法有效；`npm test` 在 web-admin 目录可独立通过。
- G13：`run-all.cjs` 登记后 50 套件全绿。

## Deletion Test

- G01 守卫层：删除它，破坏性误运行风险立即回归 → 值得保留。
- G02 CI 接线：删除它，26 个守卫重新空跑 → 值得保留。
- G13 登记项：删除它，套件静默不跑 → 值得保留。
