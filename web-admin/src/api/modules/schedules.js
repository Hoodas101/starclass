import request from '../request'

// 排课与排期规则
export const getSchedules = (params) => request.get('/schedules', { params })
export const getScheduleOptions = (params) => request.get('/schedules/options', { params })
export const addSchedule = (data) => request.post('/schedules', data)
export const addRecursiveSchedule = (data) => request.post('/schedules/recursive', data)
export const updateSchedule = (id, data) => request.put(`/schedules/${id}`, data)
export const deleteSchedule = (id) => request.delete(`/schedules/${id}`)
export const getScheduleDetail = (id) => request.get(`/schedules/${id}`)
export const checkScheduleConflict = (data) => request.post('/schedules/conflict-check', data)

// 排课录名（P0-1）：管理员代录名 / 代取消报名
export const enrollScheduleStudent = (id, data) => request.post(`/schedules/${id}/enroll`, data)
export const unenrollScheduleStudent = (id, data) => request.delete(`/schedules/${id}/enroll`, { data })

// 周期排课规则（增量 P1-7）：此前只增不减，无法编辑/删除
export const getScheduleRules = (params) => request.get('/schedules/rules', { params })
export const updateScheduleRule = (id, data) => request.put(`/schedules/rules/${id}`, data)
// cascade 必须走 query：后端读的是 req.query.cascade。
// 之前放在 body 里 → 级联永不生效，但前端照样提示「已取消 N 场」，课还在、家长也没收到通知。
export const deleteScheduleRule = (id, params) => request.delete(`/schedules/rules/${id}`, { params })
