import request from '../request'

// 教师 / 场地 / 课程资源
export const getTeachers = (params) => request.get('/admin/teachers', { params })
export const getTeacherOptions = (params) => request.get('/admin/teachers/options', { params })
export const getStaffOptions = (params) => request.get('/admin/staff-options', { params })
export const addTeacher = (data) => request.post('/admin/teachers', data)
export const updateTeacher = (id, data) => request.put(`/admin/teachers/${id}`, data)
export const deleteTeacher = (id) => request.delete(`/admin/teachers/${id}`)
export const getClassrooms = (params) => request.get('/admin/classrooms', { params })
export const getCourses = (params) => request.get('/admin/courses', { params })
// 存量脏数据体检 / 一次性安全清理
export const getDataHealth = () => request.get('/admin/data-health')
export const runDataCleanup = (actions) => request.post('/admin/data-cleanup', { actions })
export const getCourseOptions = (params) => request.get('/admin/courses/options', { params })
export const addCourse = (data) => request.post('/admin/courses', data)
export const updateCourse = (id, data) => request.put(`/admin/courses/${id}`, data)
export const deleteCourse = (id) => request.delete(`/admin/courses/${id}`)

// 场地管理（增量 P1-6）：此前只有 GET，场地是只读孤儿
export const addClassroom = (data) => request.post('/admin/classrooms', data)
export const updateClassroom = (id, data) => request.put(`/admin/classrooms/${id}`, data)
export const deleteClassroom = (id, data) => request.delete(`/admin/classrooms/${id}`, { data })
