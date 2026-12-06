/**
 * 迁移 043 — 成员列表/看板复合索引（Phase 1B）
 *
 * 背景：`GET /api/students` 每行有 18 个相关子查询；在 2,000 学员合成库上
 * p50 约 22ms（SQL 层），其中 enrollments 子查询因只有单列 status 索引，
 * 每行都要扫全部 active 报名。补复合索引后同一查询降到约 3.6ms（约 6x）。
 *
 * 索引按「等值列 → 排序列 → 覆盖列」排列：
 *   · member_cards(student_id, status, expires_at)：覆盖 active 卡的 MIN/MAX/SUM 与排序
 *   · enrollments(student_id, status, created_at)：消除按 status 全扫 + 临时排序
 *   · parent_bindings(student_id, is_main DESC, id)：覆盖主家长 ORDER BY LIMIT 1
 *   · attendances(student_id, checkin_time)：覆盖 MAX(checkin_time)
 *   · orders(student_id, status, payable_amount, paid_at)：覆盖累计消费/笔数/最近购买
 *
 * 全部 IF NOT EXISTS，可重复执行；仅增索引，不改数据与查询语义。
 */
function up(db) {
  const hasTable = (name) => !!db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?"
  ).get(name);

  if (hasTable('member_cards')) {
    db.exec('CREATE INDEX IF NOT EXISTS idx_member_cards_student_status_expires ON member_cards(student_id, status, expires_at)');
  }
  if (hasTable('enrollments')) {
    db.exec('CREATE INDEX IF NOT EXISTS idx_enrollments_student_status_created ON enrollments(student_id, status, created_at)');
  }
  if (hasTable('parent_bindings')) {
    db.exec('CREATE INDEX IF NOT EXISTS idx_parent_bindings_student_main_id ON parent_bindings(student_id, is_main DESC, id)');
  }
  if (hasTable('attendances')) {
    db.exec('CREATE INDEX IF NOT EXISTS idx_attendances_student_checkin ON attendances(student_id, checkin_time)');
  }
  if (hasTable('orders')) {
    db.exec('CREATE INDEX IF NOT EXISTS idx_orders_student_status_amount_paid ON orders(student_id, status, payable_amount, paid_at)');
  }
}

module.exports = { up };
