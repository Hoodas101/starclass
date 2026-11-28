import request from '../request'

// 上课记录与课时统计
export const getAttendances = (params) => request.get('/attendances', { params })
export const getAttendanceSummary = (params) => request.get('/attendances/summary', { params })
export const getStudentAttendances = (id, params) => request.get(`/attendances/student/${id}`, { params })
