// Web 侧默认权限表唯一定义（零依赖常量模块）。
// 权威源为后端 backend/utils/index.js 的 DEFAULT_PERMS，由 tools/check-perms-contract.mjs 校验一致性。
// admin 不列于此：各端均以 role==='admin' 直接放行（后端 resolvePerms 返回 ['*']）。
// coachstats 须与 hubs/StaffHub.vue 的 roles 对齐，否则教练看得到课时页却 403。
export const DEFAULT_PERMS = {
  coach: ['students', 'schedule', 'checkin', 'leave', 'coachstats'],
  sales: ['dashboard', 'sales', 'students', 'growth'],
}
