#!/usr/bin/env node
/**
 * Phase 0 API 基线基准（隔离库 + 隔离端口，绝不触碰真实库）。
 *
 * 目的：在优化前固定 workload，产出可重复的 p50/p95，而不是用「感觉快了」验收。
 * 用法：
 *   node tools/bench-api.cjs
 *   BENCH_ITER=50 BENCH_PORT=3217 node tools/bench-api.cjs
 *   BENCH_SCALE=2000 BENCH_OUT=perf/baseline-api-scale2000.json node tools/bench-api.cjs
 *
 * 输出：控制台表格 + 指定 JSON（默认 perf/baseline-api.json）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { bootstrap, resolveStaffIdentities } = require('../backend/tests/_bootstrap.cjs');

process.env.NODE_ENV = 'test';
process.env.PORT = process.env.BENCH_PORT || '3217';
const ITER = Math.max(5, Number(process.env.BENCH_ITER) || 30);
const WARMUP = Math.max(1, Number(process.env.BENCH_WARMUP) || 5);
const SCALE = Math.max(0, Number(process.env.BENCH_SCALE) || 0);

bootstrap('/tmp/starclass-bench');
// 工具位于仓库根 tools/，依赖安装在 backend/node_modules；显式解析避免 Node 从 tools/ 向上找不到。
const Database = require('../backend/node_modules/better-sqlite3');
const db = new Database(process.env.DB_PATH);
const ids = resolveStaffIdentities(db);

/** 在隔离库灌入合成规模数据；只写 /tmp 临时库，绝不触碰真实库。 */
function seedScale(database, count) {
  if (!count) return;
  const now = Date.now();
  const insStudent = database.prepare(`
    INSERT INTO students (id, name, status, join_date, created_at, updated_at)
    VALUES (?, ?, 'active', ?, ?, ?)
  `);
  const insOrder = database.prepare(`
    INSERT INTO orders (id, order_no, student_id, student_name, order_type, items,
      total_amount, discount_amount, payable_amount, status, paid_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'membership', '[]', ?, 0, ?, 'paid', ?, ?, ?)
  `);
  const tx = database.transaction(() => {
    for (let i = 0; i < count; i++) {
      const sid = `BENCH_STU_${i}`;
      const name = `基准学员${i}`;
      insStudent.run(sid, name, '2026-01-01', now, now);
      // 每个学员 4 笔订单，制造列表/聚合的规模压力
      for (let j = 0; j < 4; j++) {
        const oid = `BENCH_ORD_${i}_${j}`;
        insOrder.run(oid, `BENCH_NO_${i}_${j}`, sid, name, 1000, 1000, now, now, now);
      }
    }
  });
  tx();
}

seedScale(db, SCALE);
const tv = (db.prepare('SELECT token_version FROM users WHERE openid = ?').get(ids.admin) || {}).token_version || 0;
const { generateToken } = require('../backend/utils');
const token = generateToken({ openid: ids.admin, role: 'admin', tv });

const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const monthStart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
const monthEnd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())}`;

const ENDPOINTS = [
  { name: 'health', path: '/api/health', auth: false },
  { name: 'students', path: '/api/students?page=1&pageSize=20', auth: true },
  { name: 'orders', path: '/api/orders?page=1&pageSize=20', auth: true },
  { name: 'schedules', path: `/api/schedules?startDate=${monthStart}&endDate=${monthEnd}&page=1&pageSize=20`, auth: true },
  { name: 'classes', path: '/api/classes?page=1&pageSize=20', auth: true },
  { name: 'dashboard', path: '/api/admin/dashboard', auth: true },
  { name: 'finance-summary', path: `/api/finance/summary?startDate=${monthStart}&endDate=${monthEnd}`, auth: true },
  { name: 'settings', path: '/api/settings', auth: false },
];

const BASE = `http://127.0.0.1:${process.env.PORT}`;

async function waitHealth(retries = 80) {
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.status === 200) return true;
    } catch (e) { /* retry */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function hit(ep) {
  const headers = ep.auth ? { Authorization: 'Bearer ' + token } : {};
  const t0 = process.hrtime.bigint();
  const res = await fetch(BASE + ep.path, { headers });
  const body = await res.text();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { status: res.status, bytes: Buffer.byteLength(body), ms };
}

(async () => {
  require('../backend/server');
  if (!await waitHealth()) {
    console.error('服务器启动失败');
    process.exit(2);
  }

  const results = [];
  for (const ep of ENDPOINTS) {
    for (let i = 0; i < WARMUP; i++) await hit(ep);
    const samples = [];
    let last = null;
    for (let i = 0; i < ITER; i++) {
      last = await hit(ep);
      if (last.status !== 200) break;
      samples.push(last.ms);
    }
    samples.sort((a, b) => a - b);
    const rec = {
      name: ep.name,
      path: ep.path,
      status: last && last.status,
      bytes: last && last.bytes,
      iterations: samples.length,
      minMs: samples.length ? +samples[0].toFixed(2) : null,
      p50Ms: samples.length ? +percentile(samples, 50).toFixed(2) : null,
      p95Ms: samples.length ? +percentile(samples, 95).toFixed(2) : null,
      maxMs: samples.length ? +samples[samples.length - 1].toFixed(2) : null,
      meanMs: samples.length ? +(samples.reduce((s, x) => s + x, 0) / samples.length).toFixed(2) : null,
    };
    results.push(rec);
    console.log(`${rec.status === 200 ? 'OK ' : 'ERR'} ${rec.name.padEnd(16)} p50=${String(rec.p50Ms).padStart(7)}ms p95=${String(rec.p95Ms).padStart(7)}ms bytes=${rec.bytes}`);
  }

  const out = {
    generatedAt: new Date().toISOString(),
    node: process.version,
    port: process.env.PORT,
    iterations: ITER,
    warmup: WARMUP,
    syntheticStudents: SCALE,
    syntheticOrders: SCALE * 4,
    dbPath: process.env.DB_PATH,
    results,
    note: '隔离种子库基线；仅用于相对比较，不代表生产数据规模。',
  };
  const file = path.join(process.cwd(), process.env.BENCH_OUT || 'perf/baseline-api.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  console.log(`\n已写入 ${file}`);
  db.close();
  process.exit(results.some((r) => r.status !== 200) ? 1 : 0);
})().catch((e) => {
  console.error('BENCH FATAL', e);
  process.exit(2);
});
