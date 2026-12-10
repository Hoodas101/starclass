<template>
  <HubPage title="教学运营" :tabs="tabs" default-tab="schedule" />
</template>

<script setup>
import HubPage from '@/components/HubPage.vue'
import ClassesView from '@/views/classes/index.vue'
import ScheduleView from '@/views/schedule/index.vue'
import CheckinView from '@/views/checkin/index.vue'
import LeaveView from '@/views/leave/index.vue'
import MakeupView from '@/views/makeup/index.vue'
import AttendanceRecordsView from '@/views/attendance-records/index.vue'

const tabs = [
  { key: 'classes', label: '课程', comp: ClassesView, roles: ['admin'], perm: 'courses' },
  { key: 'schedule', label: '排期', comp: ScheduleView, roles: ['admin', 'coach'], perm: 'schedule' },
  { key: 'checkin', label: '签到', comp: CheckinView, roles: ['admin', 'coach'], perm: 'checkin' },
  { key: 'leave', label: '请假', comp: LeaveView, roles: ['admin', 'coach'], perm: 'leave' },
  { key: 'attendance', label: '上课记录', comp: AttendanceRecordsView, roles: ['admin', 'coach'], perm: 'checkin' },
  { key: 'makeup', label: '补课/调课', comp: MakeupView, roles: ['admin', 'coach'], perm: 'schedule' },
]
</script>
