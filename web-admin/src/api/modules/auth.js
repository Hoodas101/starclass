import request from '../request'

// 认证与个人资料
export const login = (data) => request.post('/auth/login', data)
export const getProfile = () => request.get('/auth/getProfile')
export const changePassword = (data) => request.post('/auth/changePassword', data)

// 个人资料（P1-D3）：后端 updateProfile 已完整支持改手机号，前端此前零调用
export const updateProfile = (data) => request.post('/auth/updateProfile', data)
