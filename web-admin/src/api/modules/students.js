import request from '../request'

// 学员档案与体测
export const getStudents = (params) => request.get('/students', { params })
export const getStudentOptions = (params) => request.get('/students/options', { params })
export const getStudentDetail = (id) => request.get(`/students/${id}`)
export const addStudent = (data) => request.post('/students', data)
export const updateStudent = (id, data) => request.put(`/students/${id}`, data)
export const deleteStudent = (id) => request.delete(`/students/${id}`)
export const importStudents = (data) => request.post('/students/import', data)

// 成员时间线（借鉴 trycompai/crm 的 Activity feed）
export const getStudentTimeline = (id) => request.get(`/students/${id}/timeline`)

// 体测记录（P1-D4）：学员训练效果沉淀 + 趋势
export const getPhysicalTests = (params) => request.get('/physical-tests', { params })
export const addPhysicalTest = (data) => request.post('/physical-tests', data)
export const updatePhysicalTest = (id, data) => request.put(`/physical-tests/${id}`, data)
export const deletePhysicalTest = (id) => request.delete(`/physical-tests/${id}`)
