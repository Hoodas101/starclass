# ADR-012（批次 14）：A04 — api/modules 按域物理拆分

- 日期：2026-11-28
- 状态：已实施
- 关联：A04、G17

## 背景

`web-admin/src/api/modules/index.js` 单文件堆了 156 个导出，仅靠注释分组。问题是：新增接口只能往同一文件追加，改动冲突面大；看不出某个域的边界；任何导出名漂移也没有机器约束。

## 决策

按业务域物理拆成 18 个文件（auth / students / schedules / resources / communication / settings / leave / checkin / attendance / orders / membership / dashboard / payroll / comments / growth / trial / makeup / finance），`index.js` 退化为纯 re-export。

采用"导出面快照"而非"按文件路径重写调用方"作为迁移策略：所有既有 `import { xxx } from '@/api/modules'` 保持不变，拆分对调用方透明；`tests/api-modules-exports.test.mjs` 钉死 156 个导出名、无重复定义、index 无直接定义、每个域文件都从 `../request` 引入。

## 改动

- 新增 18 个域文件；`index.js` 仅保留 18 行 `export * from`。
- 新增 `web-admin/tests/api-modules-exports.test.mjs`，接入 `npm test`（CI `web-build` 自动执行）。
- 未改任何接口 URL、参数、返回处理，也未改调用方 import。

## 验证

- 拆分前后导出名集合逐项 diff：156/156 完全一致，无重复。
- `npm test`：5 套件全通过（新增导出面守卫 1 项）；`npm run build` 通过，产物按域生成独立 chunk。
- 判别性：临时删除 `getProfile` 导出后守卫 exit 1，恢复后 exit 0。

## Deletion Test

- 删除了单文件聚合实现（`index.js` 中 156 条 `export const`），新实现按域分布；旧入口仍兼容，但不再承担定义职责。
