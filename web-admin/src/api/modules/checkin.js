import request from '../request'

// 签到
export const getCheckinRecords = (params) => request.get('/checkin/records', { params })
export const getCheckinToday = (params) => request.get('/checkin/today', { params })
export const checkinTeacher = (data) => request.post('/checkin/teacher', data)
