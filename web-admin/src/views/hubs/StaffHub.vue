<template>
  <HubPage title="团队管理" :tabs="tabs" default-tab="staff" />
</template>

<script setup>
import HubPage from '@/components/HubPage.vue'
import StaffView from '@/views/staff/index.vue'
import CoachStatsView from '@/views/coach-stats/index.vue'

const tabs = [
  { key: 'staff', label: '员工', comp: StaffView, roles: ['admin'], perm: 'staff' },
  { key: 'coachstats', labelKey: 'instructor', labelSuffix: '课时', comp: CoachStatsView, roles: ['admin', 'coach'], perm: 'coachstats' },
]
</script>
