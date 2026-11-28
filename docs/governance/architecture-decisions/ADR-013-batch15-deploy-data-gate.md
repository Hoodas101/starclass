# ADR-013（批次 15）：A05 — 真实库部署后巡检采用"默认告警 / opt-in 阻断"

- 日期：2026-11-28
- 状态：已实施（原生部署脚本）
- 关联：A05、G14a、ADR-007

## 背景

G14a 已在 CI 用隔离种子库验证 `data-consistency-check.js --strict`，但它看不到生产真实库。把 strict 直接接进 `deploy.sh` 会使历史存量异常（订单-会员卡割裂、积分流水漂移等）阻断升级——这些是存量数据问题，不是本次部署引入的，且自动回填会伪造审计线索。

## 决策

在原生 `deploy.sh` 的 DB 初始化/备份之后、dist 快照与停服之前插入只读巡检：

- 默认 `DATA_CHECK=warn`：异常只告警，部署继续；
- `DATA_CHECK=strict bash deploy.sh`：异常 exit 1，立即终止部署；
- 巡检 exit 2（库不存在/不可读）在两种模式下都终止；
- 非法 `DATA_CHECK` 值直接拒绝，避免拼错后静默降级为 warn。

选这个位置是因为此时旧服务仍在运行、旧 `dist` 未被清空，失败退出既不触发回滚 trap，也不会把线上带下线。

## 改动

- `deploy.sh`：新增 `[2.5/4] 数据一致性巡检` 段，含模式校验、参数构造、退出码分支。
- `tools/data-consistency-gate-test.mjs`：静态检查接线位置与默认模式；用隔离库验证干净库 strict=0、割裂库 warn=0 且报告 `[高]`、strict=1、缺库=2；接入 CI `architecture-gates` 与 `npm run check:data-gate`。
- 判别性：把 deploy.sh 中的巡检调用改名后自测 exit 1，恢复后 13/13 通过。

## 边界

- 容器部署（`deploy/deploy.sh` + `docker-compose.yml`）不在本批次覆盖：镜像 `.dockerignore` 排除 `tools/`，DB 位于命名卷，runner/脚本无法直接读取。若需容器侧门禁，应先把巡检脚本随镜像发布或显式 `docker compose cp` 注入，属独立运维改造。
- 本门禁只做**告警/阻断策略**，不自动修复历史异常；修复口径仍由机构按业务单据回放决定。

## 验证

- `bash -n deploy.sh` 通过。
- `npm run check:data-gate`：13/13 通过。
- 全量后端与前端门禁在合入前复验。
