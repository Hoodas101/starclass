<template>
  <div class="hub-page">
    <PageHeader :title="title" />
    <el-tabs v-model="activeTab" class="hub-tabs" @tab-change="syncUrl">
      <el-tab-pane
        v-for="t in visibleTabs"
        :key="t.key"
        :name="t.key"
        :label="t.labelKey ? $t(t.labelKey) + (t.labelSuffix || '') : t.label"
      >
        <component v-if="activeTab === t.key" :is="t.comp" :embedded="true" />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '@/components/PageHeader.vue'
import { usePerm } from '@/composables/usePerm'

const props = defineProps({
  title: { type: String, required: true },
  tabs: { type: Array, required: true },
  defaultTab: { type: String, default: '' },
})

const route = useRoute()
const router = useRouter()
const { role, has } = usePerm()

// W1：角色命中 且 有权限（若声明了 perm）才显示标签页
const visibleTabs = computed(() =>
  props.tabs.filter((t) => t.roles.includes(role.value) && (!t.perm || has(t.perm)))
)
const activeTab = ref(props.defaultTab || (props.tabs[0]?.key ?? ''))

const syncUrl = () => router.replace({ query: { ...route.query, tab: activeTab.value } })

onMounted(() => {
  const tab = route.query.tab
  if (tab && visibleTabs.value.some((t) => t.key === tab)) { activeTab.value = tab; return }
  // B5：强开不可见页签时内容回退并同步修正 URL，无 tab 参数的正常进入不受影响
  if (tab && visibleTabs.value.length) {
    activeTab.value = visibleTabs.value[0].key
    router.replace({ query: { ...route.query, tab: activeTab.value } })
    return
  }
  if (visibleTabs.value.length && !visibleTabs.value.some((t) => t.key === activeTab.value)) {
    activeTab.value = visibleTabs.value[0].key
  }
})

// R5：运行时 URL 被改成不可见页签时，与初始化保持同一判据并同步修正 URL
watch(route, (r) => {
  const tab = r.query.tab
  if (!tab) return
  if (visibleTabs.value.some((t) => t.key === tab)) { activeTab.value = tab; return }
  if (visibleTabs.value.length) {
    activeTab.value = visibleTabs.value[0].key
    router.replace({ query: { ...r.query, tab: activeTab.value } })
  }
})
</script>

<style scoped>
.hub-tabs :deep(.el-tabs__header) {
  margin-bottom: var(--t-spacing-lg);
}
</style>
