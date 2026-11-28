# ADR-010（批次 12）：notice 幽灵权限键按管理员专属收敛

- 日期：2026-11-28
- 状态：已实施（主仓 + 小程序仓）
- 关联：A02、G11

## 背景

`notice` 曾是跨三端的"幽灵权限键"：Web 员工勾选页与小程序员工页都把它列为可授予权限，Web `ParentsHub` 与小程序 `workbench.js` 用 `has('notice')` 决定入口；但后端 `backend/routes/messages.js` 的 `/notifications/create` 仅用 `isAdminReq(req)` 放行，四份 `DEFAULT_PERMS` 也从未包含 `notice`。结果是给员工勾上"发布通知"后，入口出现、点击必得 403。

## 决策

**不新增 `notice` 权限键，也不扩大后端授权面**，而是让 UI 与后端真实鉴权同口径：发布通知是管理员专属能力，按 `role === 'admin'` 放行。

理由：广播通知会触达全部家长，属于高影响面操作；为其新增可授予权限手工审核流程，与当前"仅管理员"安全边界不一致，属产品/安全决策而非架构归一。删除无效勾选比增加无效授权更安全。

## 改动

- `backend/utils/index.js`：注释钉死 `notice` 不入 `DEFAULT_PERMS` 的理由。
- `web-admin/src/views/staff/index.vue`：移除 `notice` 权限选项与文案。
- `web-admin/src/views/hubs/ParentsHub.vue`：通知页签不再做 `perm: 'notice'` 判定，仅保留 `roles: ['admin']`。
- `tools/check-perms-contract.mjs`：新增 4 项契约（后端/Web/小程序默认表不授予、员工勾选不展示、页面不做 notice 权限判定），可选 `--with-miniprogram` 追加小程序入口守卫。
- 小程序仓（ADR-MP-003）：工作台与发布页改按管理员角色判定，员工勾选移除该键；`enum-consistency-test.cjs` 增加 3 项守卫。

## 兼容性与验证

- 存量用户 `permissions` JSON 中残留的 `notice` 不参与任何判定，无需数据迁移。
- 判别性：恢复任一 `has('notice')` / `hasPerm('notice')` / `key: 'notice'` 后，对应门禁 exit 1。
- 实测：主仓权限契约 9/9；小程序枚举守卫 10 PASS / 0 FAIL；小程序统一离线门禁 5/5；Web 构建与全量后端套件在合入前复验。
