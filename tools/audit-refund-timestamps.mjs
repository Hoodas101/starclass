#!/usr/bin/env node
/**
 * GT-01 只读盘点：找出退款归属时间戳缺失的订单。
 *
 * 财务口径为 COALESCE(NULLIF(last_refunded_at, 0), updated_at)。
 * last_refunded_at = 0/NULL 的历史行会回退到 updated_at，后续任何编辑都会把
 * 退款月份搬走。本工具只读打开数据库，不执行 UPDATE/DELETE，也不生成回填文件。
 *
 * 用法：DB_PATH=/path/to/prod.db node tools/audit-refund-timestamps.mjs
 *       node tools/audit-refund-timestamps.mjs /path/to/prod.db
 */
'use strict';

const path = require('path');
const dbPath = process.argv[2] || process.env.DB_PATH;
if (!dbPath) {
  console.error('缺少 DB_PATH：请用参数或环境变量指定数据库路径（只读打开）。');
  process.exit(2);
}

let Database;
try {
  Database = require('better-sqlite3');
} catch (e) {
  console.error('缺少 better-sqlite3 依赖：' + e.message);
  process.exit(2);
}

let db;
try {
  db = new Database(path.resolve(dbPath), { readonly: true, fileMustExist: true });
} catch (e) {
  console.error('只读打开数据库失败：' + e.message);
  process.exit(2);
}

try {
  const rows = db.prepare(`
    SELECT id, order_no, order_type, refunded_amount, paid_at, last_refunded_at, updated_at
    FROM orders
    WHERE COALESCE(refunded_amount, 0) > 0
      AND (last_refunded_at IS NULL OR last_refunded_at = 0)
    ORDER BY updated_at ASC
  `).all();
  const carriers = rows.filter((r) => r.order_type === 'refund_standalone');
  const result = {
    readonly: true,
    db: path.resolve(dbPath),
    totalRowsNeedingBackfill: rows.length,
    carriersNeedingBackfill: carriers.length,
    rows,
    note: '本工具仅盘点，不修改任何记录；回填需另行人工批准。',
  };
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} finally {
  db.close();
}
