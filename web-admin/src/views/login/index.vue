<template>
  <div class="login-page">
    <!-- 左侧品牌展示区 -->
    <div class="login-brand">
      <div class="brand-inner">
        <div class="brand-logo">
          <img v-if="orgLogo" :src="orgLogo" :alt="orgName" class="brand-logo-img" />
          <el-icon v-else :size="26"><School /></el-icon>
        </div>
        <h1 v-if="orgName" class="brand-name">{{ orgName }}</h1>
        <h1 v-else class="brand-name">星课<span class="brand-en">StarClass</span></h1>
      </div>
    </div>

    <!-- 右侧表单区 -->
    <div class="login-panel">
      <div class="panel-inner">
        <h2 class="panel-title">管理端登录</h2>
        <p class="panel-sub">选择您的工作身份并输入账号信息</p>

        <el-form
          ref="loginFormRef"
          :model="loginForm"
          :rules="loginRules"
          size="large"
          @keyup.enter="handleLogin"
        >
          <div class="field-block">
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

          <div class="field-block">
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

          <div class="field-block">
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
            class="login-btn"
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
import { School, Iphone, UserFilled, Basketball, Setting, Lock } from '@element-plus/icons-vue'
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

.brand-inner {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 0 56px;
  max-width: 480px;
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
  margin-bottom: 20px;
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
  margin: 0;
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
  .role-chip,
  .login-btn {
    transition: none !important;
  }
}
</style>
