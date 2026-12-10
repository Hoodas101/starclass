<template>
  <HubPage :title="`${$t('learner')}档案`" :tabs="tabs" default-tab="students" />
</template>

<script setup>
import HubPage from '@/components/HubPage.vue'
import StudentsView from '@/views/students/index.vue'
import PointsView from '@/views/points/index.vue'

const tabs = [
  { key: 'students', labelKey: 'learner', comp: StudentsView, roles: ['admin', 'coach', 'sales'], perm: 'students' },
  // W2：积分页后端由 'growth' 键守卫，与 SalesHub 对齐
  { key: 'points', label: '积分', comp: PointsView, roles: ['admin', 'sales'], perm: 'growth' },
]
</script>
