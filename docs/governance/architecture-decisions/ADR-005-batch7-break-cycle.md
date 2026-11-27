# ADR-005：批次 7 — 切断前端循环依赖（utils→store→request→router）

- 日期：2026-11-28
- 状态：已接受
- 关联任务：G07 + G06（部分）

## 背景

确认成环：
`router/index.js:3 → utils/access.js:3 → composables/usePerm.js:2 → store/user.js:3 → api/request.js:6 → router/index.js`

更严重的是，`access.js` 内部存在**判定逻辑双份**：
- `hasPageAccess(role, perms, meta)`（纯函数，路由守卫用）
- `usePageAccess()` 的 `can(meta)`（响应式，菜单过滤用），逐行复制了同一 AND 语义

两份逻辑已因 W6 空数组语义、perms 多值规则多次同步修改，属典型"一个需求改两处"。

## 决策

1. **access.js 降级为纯判定模块**：删除 `usePageAccess()` 与 `import { usePerm }`，只保留 `hasPageAccess()`（纯函数）、`permsFromStorage()`、`DEFAULT_PERMS` 引用。此时 `access.js` 零依赖，成为真正的 Deep Module。
2. **usePerm.js 承接响应式封装**：新增 `usePageAccess()`，内部用 `hasPageAccess(role.value, perms.value, meta)`（perms 为 computed ref，故取 `.value`）复用纯函数，不再复制判定逻辑；`usePerm()` 返回值扩展 `perms` 供其使用。需 `import { hasPageAccess } from '@/utils/access'`。
3. **MainLayout.vue**：`import { usePageAccess } from '@/composables/usePerm'`（改导入源，调用方式不变）。

## 依赖方向（改后）

- `router → access`（纯函数）✓
- `usePerm → access`（纯函数）+ `usePerm → store/user`（原有）
- `store/user → request → router → access`（终点为纯函数，无环）✓
- `MainLayout → usePerm`（响应式封装）

环被切断：`access` 不再反向依赖 `usePerm`/`store`。

## 关键权衡

- **为何把响应式封装放 usePerm 而非 access**：`usePerm` 本就是响应式权限的归属地（Deep Modules：复杂性内聚）；`access` 作为被 router 同步导入的模块必须保持纯函数，否则循环无解。
- **不删除 hasPageAccess 改用 usePerm 单一实现**：router 守卫在组件外、无 Pinia 上下文，必须用纯函数读 localStorage；这是真实约束，非冗余。

## 验证

- 判别性：静态守卫检测 `access.js` 不得 import usePerm/store、不得含 usePageAccess；违反即红。
- build + 前端 27 PASS（含 Hub 回退、权限守卫用例）。
- 三角色浏览器走查（如有）不受影响：判定逻辑复用的就是原 hasPageAccess 实现。

## Deletion Test

- `usePageAccess` 从 access 移到 usePerm：属于移动而非删除，但消除了判定逻辑双份（净减一份实现）。
- access.js 的纯函数层：删除后 router 守卫无判定可用，复杂性扩散 → 值得保留。
