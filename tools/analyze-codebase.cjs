#!/usr/bin/env node
/**
 * Phase 0 保守静态分析：规模、最大文件、疑似未使用导出、重复函数名。
 *
 * 注意：本工具只产出「候选」，不证明死代码。删除前必须叠加：
 *   1) 运行时 tracing / 覆盖率；2) 全量回归；3) 独立复审；4) 可 revert 的独立提交。
 *
 * 用法：node tools/analyze-codebase.cjs
 * 输出：控制台摘要 + perf/codebase-analysis.json
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const AREAS = ['backend', 'web-admin/src', 'tools'];
const EXTS = new Set(['.js', '.mjs', '.cjs', '.vue']);
const SKIP = new Set(['node_modules', 'dist', '.git', 'reports', 'backups']);

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (EXTS.has(path.extname(e.name))) out.push(p);
  }
  return out;
}

const files = AREAS.flatMap((a) => walk(path.join(ROOT, a)));
const rel = (p) => path.relative(ROOT, p);
const read = (p) => fs.readFileSync(p, 'utf8');

// 与 wc -l 对齐：文件末尾换行不应额外算一行。
const countLines = (s) => (s ? s.split('\n').length - (s.endsWith('\n') ? 1 : 0) : 0);
const loc = {};
for (const area of AREAS) {
  loc[area] = files.filter((f) => rel(f).startsWith(area + path.sep))
    .reduce((s, f) => s + countLines(read(f)), 0);
}
const totalLoc = Object.values(loc).reduce((s, n) => s + n, 0);

// 可复现指标：去掉注释后再计数，避免把注释里的示例调用算进去。
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const backendFiles = files.filter((f) => rel(f).startsWith('backend' + path.sep));
const backendText = backendFiles.map((f) => stripComments(read(f))).join('\n');
const routeCalls = (backendText.match(/router\.(?:get|post|put|delete|patch)\s*\(/g) || []).length;
const dbCalls = (backendText.match(/db\.(?:prepare|exec|transaction)\s*\(/g) || []).length;

const sizes = files.map((f) => ({ file: rel(f), lines: countLines(read(f)) }))
  .sort((a, b) => b.lines - a.lines);

// 只分析明确的导出面，避免把路由内部函数误判为「导出」。
const EXPORT_SOURCES = [
  'backend/utils/index.js',
  'web-admin/src/utils/format.js',
  'web-admin/src/utils/tableView.js',
  'web-admin/src/constants/perms.js',
];
const exportsFound = [];
for (const src of EXPORT_SOURCES) {
  const p = path.join(ROOT, src);
  if (!fs.existsSync(p)) continue;
  const text = read(p);
  const names = new Set();
  for (const m of text.matchAll(/export\s+(?:const|function|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  const moduleBlock = text.match(/module\.exports\s*=\s*\{([\s\S]*?)\}/);
  if (moduleBlock) {
    for (const m of moduleBlock[1].matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*(?::|,|$)/g)) names.add(m[1]);
  }
  for (const name of names) exportsFound.push({ name, source: src });
}

const allText = new Map(files.map((f) => [rel(f), read(f)]));
const unusedExports = [];
const internalOnlyExports = [];
for (const exp of exportsFound) {
  let externalRefs = 0;
  let internalRefs = 0;
  const re = new RegExp(`\\b${exp.name.replace(/[$]/g, '\\$')}\\b`, 'g');
  for (const [file, text] of allText) {
    const n = (text.match(re) || []).length;
    if (file === exp.source) internalRefs += n;
    else externalRefs += n;
  }
  // 同文件内使用 > 1 次（含定义本身）说明不是死代码，只是 export 可能多余。
  if (externalRefs === 0 && internalRefs <= 1) unusedExports.push({ ...exp, internalRefs, externalRefs });
  else if (externalRefs === 0) internalOnlyExports.push({ ...exp, internalRefs, externalRefs });
}

// 同名函数候选：只看业务源码（排除测试与工具），并过滤通用局部名。
// 这仍然只是「同名」而非「同实现」，不能直接作为删减依据。
const GENERIC = new Set([
  'list', 'rows', 'total', 'router', 'cols', 'headers', 'BASE', 'getHandler',
  'mockRes', 'mockReq', 'main', 'run', 'read', 'walk', 'rec', 'pad', 'call',
  'express', 'params', 'props', 'openid', 'result', 'pageSize', 'data', 'loading',
  'error', 'name', 'id', 'status', 'query', 'body', 'value', 'item', 'index',
]);
const fnNames = new Map();
for (const f of files) {
  const r = rel(f);
  if (!(r.startsWith('backend/routes/') || r.startsWith('backend/utils/') || r.startsWith('web-admin/src/'))) continue;
  const text = read(f);
  for (const m of text.matchAll(/(?:function\s+|const\s+)([A-Za-z_$][\w$]*)\s*(?:\(|=)/g)) {
    const name = m[1];
    if (name.length < 4 || GENERIC.has(name)) continue;
    if (!fnNames.has(name)) fnNames.set(name, []);
    fnNames.get(name).push(r);
  }
}
const duplicateNames = [...fnNames.entries()]
  .filter(([, arr]) => new Set(arr).size > 1)
  .map(([name, arr]) => ({ name, files: [...new Set(arr)] }))
  .sort((a, b) => b.files.length - a.files.length)
  .slice(0, 30);

const out = {
  generatedAt: new Date().toISOString(),
  totalLoc,
  locByArea: loc,
  metrics: { routes: routeCalls, dbCalls },
  fileCount: files.length,
  largestFiles: sizes.slice(0, 20),
  exportSurface: exportsFound.length,
  exportScope: EXPORT_SOURCES,
  unusedExportCandidates: unusedExports,
  internalOnlyExportCandidates: internalOnlyExports,
  duplicateFunctionNameCandidates: duplicateNames,
  caveat: '未使用导出与重复函数名均为静态候选；删除前必须做运行时 tracing、全量回归与独立复审。',
};

const file = path.join(ROOT, 'perf/codebase-analysis.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');

console.log(`总 LOC: ${totalLoc}（${Object.entries(loc).map(([k, v]) => `${k}=${v}`).join(' / ')}）`);
console.log(`文件数: ${files.length}；路由: ${routeCalls}；DB 调用: ${dbCalls}`);
console.log(`导出面: ${exportsFound.length}，疑似死导出: ${unusedExports.length}，仅内部使用: ${internalOnlyExports.length}`);
for (const e of unusedExports.slice(0, 20)) console.log(`  - 死导出候选 ${e.source}: ${e.name}`);
for (const e of internalOnlyExports.slice(0, 20)) console.log(`  - 仅内部使用（可去 export，不可删实现） ${e.source}: ${e.name}`);
console.log(`同名函数候选: ${duplicateNames.length}（仅同名，不等于同实现；见 JSON，未用于删减决策）`);
console.log(`\n已写入 ${rel(file)}`);
