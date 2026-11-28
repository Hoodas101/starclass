# ADR-004：批次 6 — 配置文档归一与契约门禁

- 日期：2026-11-28
- 状态：已接受
- 关联任务：G12

## 背景

配置存在 5 类文档与代码脱节：
1. `RATE_MAX`：`.env.example:69=500` vs `server.js:122=600` vs 部署说明=600（部署误配风险）
2. `FORCE_PASSWORD_CHANGE`：`security.js:38` 默认开启，4 处使用，文档完全缺失
3. `DATE_TWO_DIGIT_CENTURY`：`utils/index.js:400` 默认 auto，文档缺失
4. `STAFF_DEFAULT_PASSWORD`：文档称"默认 123456"，但生产环境实际生成随机临时口令（表述错误）
5. `ENABLE_HSTS`/`ENABLE_JOB_WORKER`/`SEED_DEMO_DATA`：代码使用但文档缺失

## 决策

1. 修正 `.env.example` 五处，与代码实际语义对齐：
   - RATE_MAX 注释改为 600；补充 FORCE_PASSWORD_CHANGE、DATE_TWO_DIGIT_CENTURY、ENABLE_HSTS、ENABLE_JOB_WORKER、SEED_DEMO_DATA
   - STAFF_DEFAULT_PASSWORD 改为准确描述（生产随机、本地 123456）
   - ENABLE_JOB_WORKER 正确标注"只认 true，默认关闭"（初次草稿误写"默认开启"，对抗式核对后修正）
2. 新增 `tools/check-env-contract.mjs`：校验关键项已声明、RATE_MAX 值一致、无幽灵配置项；接入 CI architecture-gates。
3. 门禁扫描范围：递归 backend/tools/根脚本（初版硬编码文件列表导致 `BACKUP_OFFSITE_DIR` 假阳性，已修正）。

## 关键权衡

- **只改文档示例，不改代码默认值**：改代码默认值属行为变更（可能影响生产限流），本批只做"文档追上代码"，零运行时风险。
- **白名单机制**：可选接入项（WX_*、CORS_ORIGINS 等）在无代码读取点时不判幽灵，因其由框架或可选集成消费。

## 验证

- 判别性：注入 `GHOST_CONFIG` → 幽灵检测变红；恢复 → 全绿。
- 后端 50/50、367 PASS（文档改动不影响测试，仍复验确认）。

## Deletion Test

- 门禁删除后，配置漂移只剩人工比对 → 值得保留。
