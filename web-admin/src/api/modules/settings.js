import request from '../request'

// 设置 / 备份 / 导入导出
export const getSettings = () => request.get('/settings')
export const saveSettings = (data) => request.put('/settings', data)

// 数据库备份
export const getBackups = () => request.get('/settings/backups')
export const createBackup = () => request.post('/settings/backups/create')
export const deleteBackup = (filename) => request.delete(`/settings/backups/${filename}`)

// 数据导入导出（JSON，可按模块）
export const getDataModules = () => request.get('/settings/data-modules')
export const exportData = (params) => request.get('/settings/export', { params, responseType: 'blob' })
export const importData = (payload, params) => request.post('/settings/import', payload, { params })
