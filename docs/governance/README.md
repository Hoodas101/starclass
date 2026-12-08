# 治理与验证文档索引

- [PHASE0-BASELINE.md](./PHASE0-BASELINE.md)：代码/测试/API/构建基线，以及四个目标的可行性结论。
- [INVARIANTS.md](./INVARIANTS.md)：资金、权限、卡状态、幂等、数据一致性、时间、部署的不变量目录。
- [BUG-LEDGER.md](./BUG-LEDGER.md)：81 条历史缺陷 → 不变量 → 性质测试的映射台账。
- [bug-ledger.json](./bug-ledger.json)：机器可读台账（`uid` 唯一）。
- [bug-ledger-source.tsv](./bug-ledger-source.tsv)：自包含源快照。
- [VERIFICATION-LOG.md](./VERIFICATION-LOG.md)：判别性反向验证记录（含性质测试 30 FAIL 证据）。
- [PHASE1B-PERF.md](./PHASE1B-PERF.md)：性能热点、优化前后数据与回滚方式。
- [PHASE1C-DELETION.md](./PHASE1C-DELETION.md)：可证删减清单、证据与“删除一半”可行性结论。
- [PHASE1D-FUND-RISK.md](./PHASE1D-FUND-RISK.md)：微信回调、支付/取消竞态、并发退款三条资金高风险测试。
- [PHASE1E-DASHBOARD.md](./PHASE1E-DASHBOARD.md)：看板多区间聚合优化（v1.0.11）。

相关工具：

```bash
node tools/bench-api.cjs
BENCH_SCALE=2000 node tools/bench-api.cjs
node tools/analyze-codebase.cjs
node tools/build-bug-ledger.cjs
PROP_SEED=20261205 node backend/tests/property/finance-net.property.cjs
```
