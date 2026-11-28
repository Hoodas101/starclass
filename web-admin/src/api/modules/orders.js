import request from '../request'

// 订单
export const getOrders = (params) => request.get('/orders', { params })
export const addOrder = (data) => request.post('/orders', data)
export const importOrders = (data) => request.post('/orders/import', data)
export const refundOrder = (id, data) => request.post(`/orders/${id}/refund`, data)
export const refundPreview = (id) => request.get(`/orders/${id}/refund-preview`)
export const payOrder = (id) => request.post(`/orders/${id}/pay`)
export const updateOrder = (id, data) => request.put(`/orders/${id}`, data)
export const cancelOrder = (id, data) => request.post(`/orders/${id}/cancel`, data)
