import { computed } from 'vue'
import { useUserStore } from '@/store/user'
import { DEFAULT_PERMS } from '@/constants/perms'
import { hasPageAccess } from '@/utils/access'

// DEFAULT_PERMS 定义于零依赖常量模块 constants/perms.js（Web 侧唯一定义），
// 此处 re-export 以兼容既有导入方与契约门禁。
export { DEFAULT_PERMS }

export function usePerm() {
  const userStore = useUserStore()
  // 默认空角色（不再默认 admin）：缺失角色时 has() 一律返回 false，
  // 任何"管理员才可见"的能力都必须显式授权，不可依赖默认值。
  const role = computed(() => userStore.userRole || '')
  // 数据源必须是响应式的 userStore.userInfo：
  // localStorage 读取不会被 Vue 追踪，若把它当主数据源，computed 实际只依赖 role，
  // permissions 变化而 role 不变时不会失效，会一直返回旧权限。
  // localStorage 仅作 userInfo 尚未就绪时的兜底。
  const perms = computed(() => {
    let p = userStore.userInfo?.permissions
    // W6 修复：仅当 permissions 完全缺失（undefined/null）才回退 localStorage/角色默认；
    // 显式空数组 [] 表示「已配置且无任何权限」，不可再膨胀成角色默认（否则「全部取消勾选」= 恢复默认）。
    if (!Array.isArray(p)) {
      try {
        const cached = JSON.parse(localStorage.getItem('edu_user_info') || '{}')
        p = cached.permissions
      } catch { /* 忽略 */ }
    }
    return Array.isArray(p) ? p : (DEFAULT_PERMS[role.value] || [])
  })
  const has = (perm) =>
    role.value === 'admin' || perms.value.includes('*') || perms.value.includes(perm)
  return { role, perms, has }
}

/**
 * 响应式页面访问判定（MainLayout 菜单过滤用）。
 * 复用 utils/access.js 的 hasPageAccess 纯函数，保证「守卫放行的页面一定有菜单入口，
 * 守卫拒绝的页面一定没有入口」，且判定逻辑只有一份实现。
 * 置于此处而非 utils/access.js 是为了避免 access 反向依赖 store 形成循环依赖。
 */
export function usePageAccess() {
  const { role, perms } = usePerm()
  const can = (meta) => hasPageAccess(role.value, perms.value, meta)
  return { can }
}
