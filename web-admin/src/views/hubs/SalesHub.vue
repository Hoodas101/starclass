<template>
  <HubPage title="销售增长" :tabs="tabs" default-tab="orders" />
</template>

<script setup>
import HubPage from '@/components/HubPage.vue'
import OrdersView from '@/views/orders/index.vue'
import GrowthView from '@/views/growth/index.vue'
import TrialView from '@/views/trial/index.vue'
import ProductsView from '@/views/products/index.vue'
import FinanceView from '@/views/finance/index.vue'

const tabs = [
  { key: 'orders', label: '销售管理', comp: OrdersView, roles: ['admin', 'sales'], perm: 'sales' },
  { key: 'products', label: '产品服务', comp: ProductsView, roles: ['admin', 'sales'], perm: 'sales' },
  { key: 'finance', label: '财务报表', comp: FinanceView, roles: ['admin'], perm: 'dashboard' },
  { key: 'growth', label: '增长中心', comp: GrowthView, roles: ['admin', 'sales', 'coach'], perm: 'growth' },
  // 试听预约：后端 GET/PUT /api/trial 面向全体员工，但预约会自动生成增长中心线索，故与增长中心同权限
  { key: 'trial', label: '试听预约', comp: TrialView, roles: ['admin', 'sales', 'coach'], perm: 'growth' },
]
</script>
