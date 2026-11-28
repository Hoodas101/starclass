import request from '../request'

// 家长沟通 / 反馈 / 通知
export const getParents = (params) => request.get('/admin/parents', { params })
export const sendMessage = (data) => request.post('/messages/send', data)

// 反馈
export const getFeedback = (params) => request.get('/feedback', { params })
export const updateFeedbackStatus = (id, data) => request.put(`/feedback/${id}/status`, data)
export const replyFeedback = (id, data) => request.put(`/feedback/${id}/reply`, data)

// 通知（管理端）
export const getMyNotices = (params) => request.get('/notifications/list', { params })
export const getNoticeUnreadCount = () => request.get('/notifications/unread-count')
export const markNoticeRead = (data) => request.post('/notifications/read', data)
export const markAllNoticesRead = () => request.post('/notifications/read-all')
export const publishNotice = (data) => request.post('/notifications/create', data)
export const getNoticeAdminList = (params) => request.get('/notifications/admin/list', { params })
export const deleteNotice = (id) => request.delete(`/notifications/${id}`)
export const generateRenewalNotices = () => request.post('/notifications/generate-renewal')
