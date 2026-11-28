import request from '../request'

// 财务报表
// 财务报表
export const getFinanceSummary = (params) => request.get('/finance/summary', { params })
export const getFinanceMonthly = (params) => request.get('/finance/monthly', { params })
export const getFinanceByProduct = (params) => request.get('/finance/by-product', { params })
export const getFinanceBySales = (params) => request.get('/finance/by-sales', { params })
