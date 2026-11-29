/**
 * GT-05：JWT 吊销校验 fail-open 的可观测性出口。
 *
 * 当前设计在 DB 读取异常时选择放行请求（可用性优先）。该决策必须被稳定地观测到，
 * 否则「吊销在异常窗口内静默失效」无法被发现。输出固定前缀 + 结构化 JSON，
 * 便于日志系统按 code 聚合告警。
 */
'use strict';

const MARKER = '[auth-fail-open]';

function logAuthFailOpen({ openid, path, error } = {}) {
  const record = {
    level: 'WARN',
    code: 'AUTH_TOKEN_REVOCATION_FAIL_OPEN',
    at: Date.now(),
    openid: openid || '',
    path: path || '',
    error: String((error && error.message) || error || ''),
  };
  // console.warn 走 stderr，不依赖业务日志配置；固定前缀便于 grep / 采集。
  console.warn(`${MARKER} ${JSON.stringify(record)}`);
  return record;
}

module.exports = { logAuthFailOpen, MARKER };
