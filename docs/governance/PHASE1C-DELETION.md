# Phase 1C 可证删减

- 基线：`145fe4c`（Phase 1B 完成）
- 原则：**只删除有静态证据的未使用绑定/导入/局部函数**；不删除无法证明零引用的代码。
- 结论：可证删减规模很小（净减 13 行），**“删除一半代码”仍无证据支撑**。

## 1. 方法

1. `npx eslint@8` + `no-unused-vars` 扫描 `backend/utils`、`backend/routes`、`web-admin/src`（`.js`）。
2. 对 `backend/utils/index.js` 的 27 个导出逐个统计外部引用，确认 0 个零引用导出。
3. 对 4 个明确导出模块（29 个导出）做内部/外部引用区分，确认 3 个“仅内部使用”。
4. 每个候选人工核对上下文；删除后跑全量回归与前端构建。

## 2. 实际删减

| 文件 | 删除内容 | 证据 |
|---|---|---|
| `backend/routes/attendances.js` | 未使用的 `fail` 导入；未使用的 7 个 query 解构变量 | ESLint `no-unused-vars` |
| `backend/routes/auth.js` | 未使用的 `safeUnlinkAvatar()` 函数；两处未使用的 `gender` 解构 | ESLint；全仓 `grep` 仅定义处 |
| `backend/routes/classes.js` | 未使用的 `canViewStudentData` 导入 | ESLint |
| `backend/routes/settings.js` | `deleteBackup()` 的未使用返回值赋值 | ESLint |
| `backend/routes/wxpay.js` | 未使用的 `user` 查询 | ESLint |
| `backend/utils/data-health.js` | 未使用的 `now` 导入 | ESLint |
| `backend/utils/wechat-pay.js` | 未使用的 `crypto`、`generateId`、`now` 导入 | ESLint |
| `web-admin/src/utils/format.js` | `CARD_NO_EXPIRY_TS`、`isCardNoExpiry` 去掉多余 `export`（实现保留） | 仅本文件使用 |
| `web-admin/src/utils/tableView.js` | `SYSTEM_VIEWS` 去掉多余 `export`（实现保留） | 仅本文件使用 |

统计：**9 个文件，+9 / −22 行，净减 13 行**。其中真正的代码删除是 `safeUnlinkAvatar` 与未使用导入/解构；3 个 `export` 关键字删除不改变运行时行为。

## 3. 未删除的内容（有证据不足或明确用途）

- `backend/utils/index.js` 的 27 个导出：外部引用均 > 0，未删。
- `tools/uitest/`：被 `.gitignore` 忽略，但 `TEST-GUIDE.md` 与 `dark-mode-audit.mjs` 有引用，属有意归档。
- `migrations/`：迁移账本需要保留历史，不按“当前代码未引用”删除。
- 审计报告、ADR、历史台账：有追溯价值，不删。
- 同名函数候选 30 组：只是同名，不是同实现；无 AST/运行时证据，未删。

## 4. 验证

- `npx eslint@8 ... no-unused-vars`：后端 `backend/utils` + `backend/routes` 从 **18 项降到 0 项**；前端 `web-admin/src` `.js` 为 0。
- `node backend/tests/run-all.cjs` → **57/57 套件，367 PASS / 0 FAIL / 0 WARN**。
- `cd web-admin && npm test` → 124 PASS + 导出面守卫；`npm run build` 通过（3.67s）。
- 删除 `export` 关键字后，`api/modules` 导出面守卫仍通过（未影响对外导出）。

## 5. 回滚

`git revert <本工单 commit>` 即可恢复全部删除内容；无数据库、无迁移、无配置变更。

## 6. 对“删除一半代码”的结论

- 当前可证删减仅 **13 行净减**，占 72,641 行的 **0.02%**。
- 要达到 50%（约 36,000 行），必须先有：
  1. 运行时覆盖率/tracing（哪些路由/函数真实被调用）；
  2. AST 级重复实现识别（不是同名）；
  3. 等价性测试（删除前后行为一致）；
  4. 按域分批、每批可 revert。
- 在这些证据建立前，任何大规模删除都是不可验收的。
