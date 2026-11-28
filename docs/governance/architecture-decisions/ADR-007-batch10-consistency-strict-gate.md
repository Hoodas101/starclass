# ADR-007：批次 10 — 数据巡检 strict 接入 CI（隔离种子库）

- 日期：2026-11-28
- 状态：已接受
- 关联任务：G14a（G14 的可安全实施部分）

## 背景

`tools/data-consistency-check.js --strict` 已具备"发现异常退出 1"的能力，但从未进入 CI；此前它只在人工排查存量库时使用。直接将"部署后真实库"接进 GitHub Actions 不可行：Docker 镜像的 `.dockerignore` 排除 `tools/`，业务库在容器卷中，runner 无法访问；且存量生产库可能存在历史口径差异，strict 会直接阻断发布。

## 决策

1. 在 CI 新增 `data-consistency` job：Node 20 → `npm ci` → `DB_PATH=/tmp/ci-consistency.db` → `db/init.js` → `db/seed.js` → `node tools/data-consistency-check.js --strict`。
2. 门禁对象是**与 seed.js 完全一致的新库**，验证"建库→42 个迁移→种子数据→巡检"链路不产生割裂台账。
3. 真实库部署后的告警/拦截仍保留为 A05，需运维策略裁决后再接。

## 备选方案与否决理由

- **runner 直连生产库** → 否决：网络与凭据不可控，且巡检只读语义不应被 CI 权限扩大。
- **对存量库直接启用 strict** → 否决：历史异常会让发布门禁永久红灯，属"用门禁阻断而非治理"。
- **完全不接 CI** → 否决：巡检脚本本身会随迁移/种子改动漂移，缺乏自动验证。

## 验证

- 本地等价执行：隔离库初始化 + 种子 + strict → 6 项巡检全部通过、异常 0、exit 0。
- 判别性验证：人为断开一条会员卡 `order_id` 后，同一命令 exit 1（确认不是"永远绿"的门禁）。

## Deletion Test

- 无旧实现可删除；新增的是此前缺失的自动检查层，不改变巡检脚本的只读语义与退出码约定。
