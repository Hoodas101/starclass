<template>
  <HubPage title="家校沟通" :tabs="tabs" default-tab="parents" />
</template>

<script setup>
import HubPage from '@/components/HubPage.vue'
import ParentsView from '@/views/parents/index.vue'
import NotificationsView from '@/views/notifications/index.vue'
import FeedbackView from '@/views/feedback/index.vue'

const tabs = [
  { key: 'parents', label: '家长通讯录', comp: ParentsView, roles: ['admin'], perm: 'parents' },
  { key: 'notifications', label: '通知中心', comp: NotificationsView, roles: ['admin'] },
  { key: 'feedback', label: '意见反馈', comp: FeedbackView, roles: ['admin'], perm: 'feedback' },
]
</script>
