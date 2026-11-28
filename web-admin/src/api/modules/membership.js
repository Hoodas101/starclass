import request from '../request'

// 会员卡与积分排名
export const getPointsRanking = (params) => request.get('/points/ranking', { params })

export const getExpiringCards = (params) => request.get('/membership/expiring', { params })
export const getCardTypes = (params) => request.get('/membership/card-types', { params })
export const addCardType = (data) => request.post('/membership/card-type', data)
export const updateCardType = (id, data) => request.put(`/membership/card-type/${id}`, data)
export const deleteCardType = (id) => request.delete(`/membership/card-type/${id}`)
export const pauseCard = (data) => request.post('/membership/pause', data)
export const resumeCard = (data) => request.post('/membership/resume', data)

// 会员卡转让（增量 P1-8）：卡种已在售 transferable=1，转让能力此前完全缺失
export const transferCard = (cardId, data) => request.post(`/membership/card/${cardId}/transfer`, data)
// 订阅卡：把待生效的顺延卡提前激活（会作废同科目在途旧卡）
export const activateCardNow = (cardId) => request.post(`/membership/card/${cardId}/activate-now`)

// 会员卡明细（到店限次展示 / 卡列表）
export const getMemberCards = (params) => request.get('/membership/cards', { params })
