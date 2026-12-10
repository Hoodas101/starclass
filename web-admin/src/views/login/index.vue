<template>
  <div class="login-page">
    <!-- 左侧品牌展示区：建筑感柔和极光画布 + 细密点阵 + 三大核心能力卡片 -->
    <div class="login-brand">
      <div class="brand-ambient" aria-hidden="true"></div>
      <div class="brand-grid" aria-hidden="true"></div>
      <div class="brand-inner">
        <div class="brand-logo">
          <img v-if="orgLogo" :src="orgLogo" :alt="orgName" class="brand-logo-img" />
          <el-icon v-else :size="26"><School /></el-icon>
        </div>
        <h1 v-if="orgName" class="brand-name">{{ orgName }}</h1>
        <h1 v-else class="brand-name">星课<span class="brand-en">StarClass</span></h1>
        <p class="brand-tagline">教务 · 排期 · 销售 · {{ $t('learner') }}，一体化精细运营工作台</p>

        <div class="brand-pillars">
          <div class="pillar-item">
            <span class="pillar-icon"><el-icon :size="16"><Calendar /></el-icon></span>
            <div>
              <div class="pillar-title">智能排期与点名</div>
              <div class="pillar-desc">课表冲突自动检测，考勤扣次实时同步</div>
            </div>
          </div>
          <div class="pillar-item">
            <span class="pillar-icon"><el-icon :size="16"><UserFilled /></el-icon></span>
            <div>
              <div class="pillar-title">全周期{{ $t('learner') }}档案</div>
              <div class="pillar-desc">卡项有效期、续费预警与家校沟通一目了然</div>
            </div>
          </div>
          <div class="pillar-item">
            <span class="pillar-icon"><el-icon :size="16"><TrendCharts /></el-icon></span>
            <div>
              <div class="pillar-title">实时经营与业绩看板</div>
              <div class="pillar-desc">营收趋势、签单排名与风险雷达一屏掌控</div>
            </div>
          </div>
        </div>

        <div class="brand-meta">
          <span class="brand-meta-dot"></span>
          <span>机构内部管理系统 · 安全加密访问</span>
        </div>
      </div>
    </div>

    <!-- 右侧表单区 -->
    <div class="login-panel">
      <div class="panel-inner">
        <div class="panel-eyebrow">管理端登录</div>
        <h2 class="panel-title">欢迎回来</h2>
        <p class="panel-sub">选择您的工作身份并输入账号信息</p>

        <el-form
          ref="loginFormRef"
          :model="loginForm"
          :rules="loginRules"
          size="large"
          @keyup.enter="handleLogin"
        >
          <div class="field-block" :style="{ '--i': 0 }">
            <div class="field-label">手机号</div>
            <el-form-item prop="phone">
              <el-input
                v-model="loginForm.phone"
                type="tel"
                inputmode="numeric"
                autocomplete="tel"
                placeholder="请输入 11 位手机号"
                maxlength="11"
                :prefix-icon="Iphone"
              />
            </el-form-item>
          </div>

          <div class="field-block" :style="{ '--i': 1 }">
            <div class="field-label">登录身份</div>
            <div class="role-group">
              <div
                role="button"
                tabindex="0"
                v-for="r in roles"
                :key="r.value"
                class="role-chip"
                :class="{ active: loginForm.role === r.value }"
                @click="loginForm.role = r.value"
                @keydown.enter="loginForm.role = r.value"
                @keydown.space.prevent="loginForm.role = r.value"
              >
                <span class="role-icon-wrap">
                  <el-icon :size="18"><component :is="r.icon" /></el-icon>
                </span>
                <span>{{ $roleLabel(r.value) }}</span>
              </div>
            </div>
          </div>

          <div class="field-block" :style="{ '--i': 2 }">
            <div class="field-label">登录密码</div>
            <el-form-item prop="password" :rules="passwordRules">
              <el-input
                ref="passwordRef"
                v-model="loginForm.password"
                type="password"
                show-password
                autocomplete="current-password"
                placeholder="请输入登录密码"
                maxlength="20"
                :prefix-icon="Lock"
              />
            </el-form-item>
          </div>

          <el-button
            :loading="loading"
            class="login-btn field-block"
            :style="{ '--i': 3 }"
            @click="handleLogin"
          >
            {{ loading ? '正在验证...' : '进入工作台' }}
          </el-button>
        </el-form>

        <p class="panel-footer">手机号由机构后台预设，登录后按身份进入对应界面</p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, nextTick, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { School, Iphone, UserFilled, Basketball, Setting, Lock, Calendar, TrendCharts } from '@element-plus/icons-vue'
import { useUserStore } from '@/store/user'
import { useSettingsStore } from '@/store/settings'
import { getSettings } from '@/api/modules'

const router = useRouter()
const route = useRoute()
const userStore = useUserStore()
const settingsStore = useSettingsStore()
const t = settingsStore.t

const orgName = ref('')
const orgLogo = ref('')
onMounted(async () => {
  try {
    const res = await getSettings()
    orgName.value = res?.org_info?.name || ''
    orgLogo.value = res?.org_info?.logo || ''
  } catch (e) { /* 忽略：回退到默认品牌 */ }
})

const loginFormRef = ref(null)
const passwordRef = ref(null)
const loading = ref(false)

const loginForm = reactive({
  phone: '',
  role: 'admin',
  password: ''
})

const roles = [
  { value: 'admin', label: '管理员', icon: Setting },
  { value: 'coach', label: t('instructor'), icon: Basketball },
  { value: 'sales', label: '销售', icon: UserFilled }
]

const loginRules = {
  phone: [
    { required: true, message: '请输入手机号', trigger: 'blur' },
    { pattern: /^1\d{10}$/, message: '请输入11位有效手机号', trigger: 'blur' }
  ]
}

const passwordRules = [
  { required: true, message: '请输入登录密码', trigger: 'blur' },
  { min: 6, max: 20, message: '密码长度为 6-20 位', trigger: 'blur' }
]

const handleLogin = async () => {
  if (!loginFormRef.value) return

  await loginFormRef.value.validate(async (valid) => {
    if (!valid) return

    loading.value = true
    try {
      const data = await userStore.login(loginForm)
      if (data.role !== 'admin' && data.role !== 'coach' && data.role !== 'sales') {
        ElMessage.error(data.role === 'parent' ? '家长端请使用微信小程序，管理后台面向机构员工开放' : '该账号无管理端权限，请联系管理员开通')
        userStore.logout()
        return
      }
      if (data.mustChangePassword === true) {
        ElMessage.warning('当前仍是系统默认口令，请先修改密码')
        router.push('/profile')
        return
      }
      ElMessage.success('登录成功')
      const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : ''
      if (redirect && redirect.startsWith('/') && !/^\/[\/\\]/.test(redirect) && !redirect.startsWith('/login')) {
        router.push(redirect)
      } else if (data.role === 'coach') {
        router.push('/schedule')
      } else {
        router.push('/dashboard')
      }
    } catch (error) {
      ElMessage.error(error.message || '登录失败')
      loginForm.password = ''
      nextTick(() => passwordRef.value?.focus())
    } finally {
      loading.value = false
    }
  })
}

onMounted(() => {
  if (route.query.denied === '1') {
    ElMessage.warning('该账号非管理员，无法进入管理端，请切换管理员身份登录')
  }
})
</script>

<style lang="scss" scoped>
.login-page {
  min-height: 100vh;
  display: flex;
  overflow: hidden;
  background: var(--t-bg);
}

// ============ 左侧品牌区 ============
.login-brand {
  flex: 1.05;
  min-width: 0;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  color: var(--t-text-1);
  background: var(--t-surface);
  border-right: 1px solid var(--t-line);
}

.brand-ambient {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(circle at 18% 20%, color-mix(in srgb, var(--t-accent) 12%, transparent) 0%, transparent 46%),
    radial-gradient(circle at 82% 78%, color-mix(in srgb, var(--t-accent-soft) 10%, transparent) 0%, transparent 48%);
}

.brand-grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: radial-gradient(var(--t-line-strong) 1px, transparent 1px);
  background-size: 24px 24px;
  opacity: 0.32;
  mask-image: radial-gradient(circle at 45% 45%, #000 20%, transparent 78%);
  -webkit-mask-image: radial-gradient(circle at 45% 45%, #000 20%, transparent 78%);
}

.brand-inner {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 0 56px;
  max-width: 560px;
  animation: brandIn 0.36s var(--t-ease-standard);
}

@keyframes brandIn {
  from { opacity: 0; transform: translateY(16px); }
  to { opacity: 1; transform: translateY(0); }
}

.brand-logo {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  background: var(--t-btn-primary-bg, var(--t-accent));
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 24px;
  box-shadow: var(--t-elevation-accent);

  .brand-logo-img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: 14px;
    display: block;
    background: var(--t-surface);
  }
}

.brand-name {
  font-size: var(--t-fs-4xl);
  font-weight: 700;
  margin: 0 0 12px;
  letter-spacing: -0.025em;
  line-height: 1.18;
  color: var(--t-text-1);
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.brand-en {
  font-size: var(--t-fs-base);
  font-weight: 600;
  letter-spacing: 0.1em;
  color: var(--t-accent-text);
}

.brand-tagline {
  font-size: var(--t-fs-base);
  color: var(--t-text-2);
  margin: 0 0 32px;
  line-height: 1.65;
}

.brand-pillars {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
}

.pillar-item {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 14px 16px;
  border-radius: var(--t-radius-lg);
  background: color-mix(in srgb, var(--t-bg) 72%, var(--t-surface));
  border: 1px solid var(--t-line);
}

.pillar-icon {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: var(--t-accent-bg);
  color: var(--t-accent-text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.pillar-title {
  font-size: var(--t-fs-sm);
  font-weight: 600;
  color: var(--t-text-1);
  margin-bottom: 2px;
}

.pillar-desc {
  font-size: var(--t-fs-xs);
  color: var(--t-text-3);
  line-height: 1.45;
}

.brand-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 28px;
  font-size: var(--t-fs-xs);
  color: var(--t-text-3);

  &-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--t-success);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--t-success) 20%, transparent);
  }
}

// ============ 右侧表单区 ============
.login-panel {
  flex: 1;
  min-width: 440px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--t-bg);
  padding: var(--t-spacing-2xl);
}

.panel-inner {
  width: 420px;
  max-width: 100%;
  background: var(--t-surface);
  border: 1px solid var(--t-line);
  border-radius: var(--t-radius-2xl);
  padding: 36px 36px 30px;
  box-shadow: var(--t-elevation-float);
  animation: cardIn 0.34s var(--t-ease-standard) 40ms both;
}

@keyframes cardIn {
  from { opacity: 0; transform: translateY(14px); }
  to { opacity: 1; transform: translateY(0); }
}

.panel-eyebrow {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: var(--t-radius-full);
  background: var(--t-accent-bg);
  color: var(--t-accent-text);
  font-size: var(--t-fs-2xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  margin-bottom: 14px;
}

.panel-title {
  font-size: var(--t-fs-2xl);
  font-weight: 700;
  color: var(--t-text-1);
  margin: 0 0 6px;
  letter-spacing: -0.02em;
}

.panel-sub {
  font-size: var(--t-fs-sm);
  color: var(--t-text-3);
  margin: 0 0 26px;
}

.panel-footer {
  font-size: var(--t-fs-xs);
  color: var(--t-text-3);
  text-align: center;
  margin: 22px 0 0;
  line-height: 1.6;
}

.field-block {
  animation: fieldIn 0.28s var(--t-ease-standard) both;
  animation-delay: calc(var(--i, 0) * 55ms + 80ms);
}

@keyframes fieldIn {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}

.field-label {
  font-size: var(--t-fs-xs);
  color: var(--t-text-2);
  margin-bottom: 8px;
  font-weight: 600;
}

:deep(.el-input__wrapper) {
  background: var(--t-input-bg);
  border-radius: 10px !important;
  padding: 2px 14px !important;
}

:deep(.el-input__inner) {
  color: var(--t-text-1);
  height: 46px;
  font-size: var(--t-fs-base);
}

:deep(.el-form-item) {
  margin-bottom: 20px;
}

:deep(.el-form-item__error) {
  color: var(--t-danger-text);
}

// ============ 角色选择 ============
.role-group {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-bottom: 22px;
}

.role-chip {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 13px 6px 11px;
  border-radius: 10px;
  background: var(--t-bg);
  border: 1px solid var(--t-line);
  color: var(--t-text-2);
  font-size: var(--t-fs-xs);
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease, color 0.16s ease, transform 0.14s ease, box-shadow 0.16s ease;
  user-select: none;

  .role-icon-wrap {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: var(--t-surface);
    border: 1px solid var(--t-line);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--t-text-2);
    transition: background-color 0.16s ease, color 0.16s ease, border-color 0.16s ease;
  }

  &:hover {
    background: var(--t-surface-hover);
    border-color: var(--t-line-strong);
  }

  &:active {
    transform: scale(0.97);
  }

  &.active {
    background: var(--t-accent-bg);
    border-color: var(--t-accent-line);
    color: var(--t-accent-text);
    font-weight: 600;
    box-shadow: 0 2px 8px color-mix(in srgb, var(--t-accent) 12%, transparent);

    .role-icon-wrap {
      background: var(--t-accent);
      border-color: var(--t-accent);
      color: #fff;
    }
  }
}

// ============ 登录按钮 ============
.login-btn {
  width: 100%;
  height: 48px;
  border-radius: 10px !important;
  background: var(--t-btn-primary-bg, var(--t-accent)) !important;
  border: 1px solid var(--t-accent-strong) !important;
  color: #fff !important;
  font-size: var(--t-fs-base);
  font-weight: 600;
  letter-spacing: 0.04em;
  box-shadow: 0 2px 8px rgba(0, 113, 227, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.18) !important;
  transition: transform 0.16s ease, box-shadow 0.16s ease, background-color 0.16s ease;

  &:hover {
    background: var(--t-btn-primary-hover, var(--t-accent-strong)) !important;
    box-shadow: var(--t-elevation-accent), inset 0 1px 0 rgba(255, 255, 255, 0.22) !important;
    transform: translateY(-1px);
  }

  &:active {
    transform: scale(0.98);
  }
}

@media (max-width: 960px) {
  .login-page {
    flex-direction: column;
  }

  .login-brand {
    display: none;
  }

  .login-panel {
    min-width: 0;
    padding: 32px 20px;
  }

  .panel-inner {
    padding: 32px 24px 26px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .brand-inner,
  .panel-inner,
  .field-block {
    animation: none !important;
  }

  .role-chip,
  .login-btn {
    transition: none !important;
  }
}
</style>
