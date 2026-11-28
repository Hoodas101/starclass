import request from '../request'

// 请假
export const getLeaves = (params) => request.get('/leave', { params })
export const approveLeave = (id, data) => request.put(`/leave/${id}/approve`, data)
// 员工代录请假：管理员/教练/销售为学员登记请假（家长端小程序未部署时的唯一入口）
export const applyLeave = (data) => request.post('/leave/apply', data)
