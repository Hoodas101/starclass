import request from '../request'

// 试听预约与转化
export const getTrialList = (params) => request.get('/trial/list', { params })
export const applyTrial = (data) => request.post('/trial/apply', data)
export const updateTrial = (id, data) => request.put(`/trial/${id}`, data)

// 体验课转正式学员（P0-2）：一步完成「建学员 → 线索成交 → 返回可开卡信息」
export const convertTrial = (id, data) => request.post(`/trial/${id}/convert`, data)
export const getTrialDetail = (id) => request.get(`/trial/${id}`)
