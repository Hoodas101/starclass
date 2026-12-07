#!/usr/bin/env node
/**
 * 从仓内 TSV 快照重建 bug-ledger.json。
 *
 * TSV 是自包含权威；上游审计文档只作溯源。映射表在此显式维护，
 * 避免“手工改 JSON 后无法复现”。
 *
 * 用法：node tools/build-bug-ledger.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const TSV = path.join(ROOT, 'docs/governance/bug-ledger-source.tsv');
const OUT = path.join(ROOT, 'docs/governance/bug-ledger.json');

const MAPPINGS = {
  'BUG-003': {
    propertyStatus: 'covered',
    propertyTests: ['backend/tests/property/order-race.property.cjs'],
    evidence: '支付/取消两种交错顺序均无卡钱双逃逸；静态锁住支付原子认领与取消事务内重读，移除即 1 FAIL',
  },
  'BUG-005': {
    propertyStatus: 'covered',
    propertyTests: ['backend/tests/property/wxpay-callback.property.cjs'],
    evidence: '金额缺失/不符不置 paid；refunded/cancelled 迟到回调不翻账；反向关闭金额校验 1 FAIL',
  },
  'BUG-004': {
    propertyStatus: 'covered',
    propertyTests: ['backend/tests/property/membership-refund.property.cjs'],
    evidence: '无已支付订单时 refundAmount=0、无载体单/RFND、卡权益清零；反向移除守卫 17 FAIL',
  },
  'BUG-009': {
    propertyStatus: 'partial',
    propertyTests: ['backend/tests/property/finance-net.property.cjs'],
    evidence: '跨月退款按 last_refunded_at 归集；last_refunded_at=0 回退 updated_at 的存量路径未覆盖',
  },
  'BUG-006': {
    propertyStatus: 'partial',
    propertyTests: ['backend/tests/property/finance-consistency.property.cjs'],
    evidence: '合同负债恒等式已覆盖；时效卡逐月结转生命周期未覆盖',
  },
  'BUG-007': {
    propertyStatus: 'partial',
    propertyTests: ['backend/tests/property/finance-consistency.property.cjs'],
    evidence: '负债恒等式已覆盖；退款冲销 revenue_recognitions 的具体路径未覆盖',
  },
};

const lines = fs.readFileSync(TSV, 'utf8').split('\n').filter((l) => l.trim());
const header = lines.shift().split('\t');
const rows = lines.map((line) => {
  const cols = line.split('\t');
  const r = {};
  header.forEach((h, i) => { r[h] = cols[i] || ''; });
  return r;
});

const entries = rows.map((r, i) => {
  const base = {
    uid: r.uid,
    sourceRow: i + 1,
    id: r.source_id,
    problem: r.problem,
    legacyStatus: r.legacy_status,
    invariantCandidate: r.invariant_candidate,
    propertyStatus: 'unmapped',
    mappingConfidence: 'keyword-only',
  };
  return { ...base, ...(MAPPINGS[r.uid] || {}) };
});

const counts = entries.reduce((acc, e) => {
  acc[e.propertyStatus] = (acc[e.propertyStatus] || 0) + 1;
  return acc;
}, {});

const out = {
  generatedAt: new Date().toISOString(),
  source: 'docs/governance/bug-ledger-source.tsv',
  sourceSha256: crypto.createHash('sha256').update(fs.readFileSync(TSV)).digest('hex'),
  sourceKind: 'audit-ledger-table-rows',
  upstreamSource: '/Users/huanghoodas/WorkBuddy AI/2026-10-03-21-36-20/starclass-审计修复追踪台账.md',
  upstreamSourceSha256: 'b224a92a13ffeadbb29eb8643fc3ed6951299cc80a1796ed4c82a11dceb45e5d',
  totalEntries: entries.length,
  uniqueIdLabels: new Set(entries.map((e) => e.id)).size,
  reusedIdLabels: [...new Set(entries.map((e) => e.id).filter((id) => entries.filter((x) => x.id === id).length > 1))],
  mappedEntries: (counts.covered || 0) + (counts.partial || 0),
  coveredEntries: counts.covered || 0,
  partialEntries: counts.partial || 0,
  unmappedEntries: counts.unmapped || 0,
  note: 'uid 为唯一行号；id 在后续审计轮次中被复用，不能作为唯一键。Phase 1A 已映射 4 条（1 covered / 3 partial），其余仍 unmapped。',
  entries,
};

fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`bug-ledger: ${out.totalEntries} 条，covered=${out.coveredEntries} partial=${out.partialEntries} unmapped=${out.unmappedEntries}`);
