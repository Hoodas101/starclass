import request from '../request'

// 增长中心 / 跟进 / 积分管理
export const getGrowthFunnel = () => request.get('/growth/funnel')
export const getLeads = (params) => request.get('/growth/leads', { params })
export const addLead = (data) => request.post('/growth/leads', data)
export const updateLead = (id, data) => request.put(`/growth/leads/${id}`, data)
export const deleteLead = (id) => request.delete(`/growth/leads/${id}`)
export const convertLead = (id, data) => request.post(`/growth/leads/${id}/convert`, data)
export const setLeadStage = (id, data) => request.post(`/growth/leads/${id}/stage`, data)
export const getLeadSuggestions = (params) => request.get('/growth/suggestions', { params })
export const getLeadSuggestion = (id) => request.get(`/growth/leads/${id}/suggestion`)
export const getChurnList = () => request.get('/growth/churn')
export const getRenewalList = (params) => request.get('/growth/renewal', { params })
export const getLowClasses = (params) => request.get('/growth/low-classes', { params })
export const getReferrals = () => request.get('/growth/referrals')

// 跟进任务（借鉴 trycompai/crm 的 Activity/AgentTask）
export const getFollowUps = (params) => request.get('/followups', { params })
export const getFollowUpsToday = () => request.get('/followups/today')
export const createFollowUp = (data) => request.post('/followups', data)
export const completeFollowUp = (id, data) => request.post(`/followups/${id}/complete`, data)
export const cancelFollowUp = (id) => request.post(`/followups/${id}/cancel`)
export const generateFollowUps = () => request.post('/followups/generate')

// 勿扰名单（借鉴 trycompai/crm 的 SuppressedContact）
export const getSuppressions = (params) => request.get('/admin/suppressions', { params })
export const addSuppression = (data) => request.post('/admin/suppressions', data)
export const deleteSuppression = (id) => request.delete(`/admin/suppressions/${id}`)

// 积分管理（管理端）
export const getPointsSummary = () => request.get('/growth/points/summary')
export const getPointsList = (params) => request.get('/growth/points/list', { params })
export const getPointsLogs = (params) => request.get('/growth/points/logs', { params })
export const adjustPoints = (data) => request.post('/growth/points/adjust', data)
export const getPointsAdminRanking = (params) => request.get('/growth/points/ranking', { params })
