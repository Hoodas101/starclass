import request from '../request'

// 补课 / 调课
export const getMakeupEligible = (params) => request.get('/makeup/eligible', { params })
export const assignMakeup = (data) => request.post('/makeup/assign', data)
export const cancelMakeup = (data) => request.post('/makeup/cancel', data)
export const getMakeupRecords = (params) => request.get('/makeup/records', { params })
export const rescheduleStudent = (data) => request.post('/makeup/reschedule', data)

// 请假 → 批量补课：一次课多名学员缺席时，按「同一原排期 + 多学员」一次性安排
export const batchArrangeMakeup = (data) => request.post('/makeup/batch-assign', data)
