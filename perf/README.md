# Phase 0 性能与代码分析产物

| 文件 | 内容 | 生成命令 |
|---|---|---|
| `baseline-api-seed.json` | 种子库 API p50/p95 基线 | `BENCH_ITER=30 BENCH_OUT=perf/baseline-api-seed.json node tools/bench-api.cjs` |
| `baseline-api-scale2000.json` | 2,000 学员 / 8,000 订单规模基线 | `BENCH_ITER=20 BENCH_SCALE=2000 BENCH_OUT=perf/baseline-api-scale2000.json node tools/bench-api.cjs` |
| `codebase-analysis.json` | LOC、最大文件、导出面、同名函数候选 | `node tools/analyze-codebase.cjs` |
| `property-reverse-check.txt` | 性质测试 001 反向验证（30 FAIL）证据 | 见 `docs/governance/VERIFICATION-LOG.md` |
| `phase1a-reverse-checks.txt` | Phase 1A 三类资金性质测试反向验证汇总 | 见 `docs/governance/VERIFICATION-LOG.md` |
| `phase1d-reverse-checks.txt` | Phase 1D 微信回调/竞态/并发退款反向验证汇总 | 见 `docs/governance/PHASE1D-FUND-RISK.md` |
| `phase1b-api-seed.json` | 优化后种子库基准 | `BENCH_ITER=30 BENCH_OUT=perf/phase1b-api-seed.json node tools/bench-api.cjs` |
| `phase1b-api-scale2000.json` | 优化后规模库基准 | `BENCH_SCALE=2000 BENCH_ITER=20 BENCH_OUT=perf/phase1b-api-scale2000.json node tools/bench-api.cjs` |
| `phase1b-base-seed.json` / `phase1b-base-scale2000.json` | 同环境优化前基准（`3b1b8c1`） | 在 `3b1b8c1` 工作树运行同一 bench 命令 |
| `phase1e-api-seed.json` / `phase1e-api-scale2000.json` | 看板聚合优化后基准（v1.0.11） | `BENCH_SCALE=2000 BENCH_ITER=20 BENCH_OUT=perf/phase1e-api-scale2000.json node tools/bench-api.cjs` |
| `phase1e-dashboard-equivalence.txt` | 新旧看板 JSON 深度相等证据 | 见 `docs/governance/PHASE1E-DASHBOARD.md` |

约束：
- 基准只使用 `/tmp` 隔离种子库，不读写真实库。
- 合成数据不代表生产分布，只用于相对比较与回归检测。
- `codebase-analysis.json` 中的“同名函数”不是同实现，不能直接作为删减依据。
