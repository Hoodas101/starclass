import request from '../request'

// 训练点评
export const getComments = (params) => request.get('/comments', { params })
export const addComment = (data) => request.post('/comments', data)
