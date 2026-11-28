# ADR-011（批次 13）：A03 对外错误信封零破坏归一

- 日期：2026-11-28
- 状态：已实施
- 关联：A03、G15、ADR-009

## 背景

批次 11 的审计只覆盖 500，留下两类未决问题：

1. 其余状态码仍有 32 处手写 `{ code, data, message }`，与 `fail()` 形成第二实现源；
2. Express 兜底 500 也手写信封，白名单里出现"非协议理由"的例外。

同时 Web `request.js` 与小程序 `utils/api.js` 都硬依赖 `code === 0` 成功判定、`code === 4031` 强制改密跳转和 HTTP 状态码分支；改信封或改业务码会破坏双端，属不可在此阶段承担的破坏性变更。

## 决策

**保留信封形状与全部业务码，只消除重复实现**：把 `fail()` 升级为 `{code, data, message}` 的唯一构造器，允许可选 `data` 参数（默认 `null`，旧调用零变化），把所有非协议裸响应改为委托 `fail/safeFail`。对外字节级形状不变。

唯一保留的例外是微信支付回调 `FAIL` 协议体（4×400 + 1×500），它不属于业务信封，且数量受门禁钉死。

## 改动

- `backend/utils/index.js`：`fail(message, code = 1, data = null)`；`safeFail` 仍为同体别名。
- `backend/routes/admin.js` / `finance.js` / `settings.js`、`backend/server.js`：33 处裸响应改为 `fail(msg, code[, data])`，含：
  - `4031` 强制改密：`fail('...', 4031)`，双端跳转语义不变；
  - 场地冲突 400：`fail(msg, 400, classroomConflictPayload(conflicts))`；
  - 健康检查 503：`fail('数据库不可用', 503, { status: 'db_error', time })`；
  - Express 兜底 500 不再白名单，改走 `fail(..., 500)`；
  - 框架客户端错误（动态 `res.status(status)`，400/413/415）同样改走 `fail(msg, status)`。
- `tools/check-fail-contract.mjs`：扫描范围从 500 扩到所有 `res.status(N).json`（含动态变量 `status`）；白名单收敛为"wxpay FAIL 且必须恰好 5 处"，数量漂移即失败。
- `tools/check-fail-contract-test.mjs`：自测从 10 例扩到 13 例，新增裸 403、条件守卫后 return、动态状态码三类漏报用例；修正前缀判定（`if (...) return res...` 也算响应语句）。
- CI 与 `npm run check:fail` 继续复用同一门禁。

## 兼容性

- `fail()` 新增第三个可选参数，旧调用返回的 `data` 仍是 `null`，顺序仍是 `{code, data, message}`。
- Web 与小程序不需要改动：成功码 0、4031、HTTP 状态映射、错误文案全部保持原值。
- 存量客户端若依赖 `data: null` 或字段顺序，行为不变。

## 验证

- 门禁实仓：503 处错误响应 / 498 委托 / 5 微信协议白名单 / 0 越界。
- 判别自测：13/13（含 4xx 裸响应、条件 return、动态状态码、注释/字符串伪造、白名单数量漂移、空扫描）。
- 后端全量：51/51 套件，367 PASS / 0 FAIL / 0 WARN。
- 前端与小程序门禁在合入前复验。
