# 隐式不变量目录（Phase 0）

> 状态：**目录已建立，尚未全部证明**。每条不变量必须标注证据类型：`测试` / `属性测试` / `模型检查` / `未验证`。
> 目的不是宣称“已证明”，而是把散落在代码、测试、审计报告中的隐含假设变成可检查的命题。

## A. 资金与财务口径（最高风险）

| ID | 不变量 | 当前证据 | 缺口 | 建议方法 |
|---|---|---|---|---|
| I-M1 | 任一统计范围内 `net = gross − refunded` | `finance-refund-regression.cjs`、`round6 P6b` | 仅覆盖部分区间/维度 | 属性测试：随机订单/退款序列，检查所有报表恒等式 |
| I-M2 | 收入按 `paid_at` 归属支付月；退款按 `last_refunded_at` 归属退款月 | `accounting-policy-regression.cjs` 10/10；`finance-net.property.cjs` 30/30（跨月） | 存量 `last_refunded_at=0` 行仍回退 `updated_at`，未覆盖 | 属性测试 + 只读盘点；回填需人工批准 |
| I-M3 | 合同负债 = 全期已收净额 − 全期累计结转，且为时点存量 | `accounting-policy-regression` U15；`finance-consistency.property.cjs` 2/2 | 未覆盖时效卡逐月结转生命周期 | 模型检查：退款/结转状态机；属性测试组合序列 |
| I-M4 | 累计退款 ≤ 订单 `payable_amount`；单次退款 ≤ 剩余可退额 | `refund-clamp.property.cjs` 180/180；`membership-refund.property.cjs` 150/150 | 并发退款仅部分覆盖 | 属性测试 + 并发模型（两请求同时退） |
| I-M5 | 无已支付订单的卡不得产生现金退款 | `membership-refund.property.cjs` 150/150；反向移除守卫 17 FAIL | 载体订单分支当前不可达，属潜在路径 | 属性测试：卡/订单状态组合；模型检查护栏 |
| I-M6 | 退款载体单 `payable=0`、`refunded=退款额`、`order_type!='refund'` | `finance-refund-regression` G 段静态守卫；`membership-refund` 断言无独立载体单 | 载体单正向构造仍未覆盖 | 属性测试：构造载体单后检查报表净额 |
| I-M7 | 排名合计 = 本月净营收（含空签单人/未分配桶） | `round6 P6b`；`finance-consistency.property.cjs` 2/2 | 仅单月夹具 | 属性测试：随机签单人/空值/退款组合 |

## B. 权限与身份

| ID | 不变量 | 当前证据 | 缺口 | 建议方法 |
|---|---|---|---|---|
| I-P1 | 服务端显式 `permissions=[]` 表示无权限，不得回退角色默认 | `getprofile-perms`、`role-guard-probe`、`consistency-guard` | 旧会话兼容分支需持续回归 | 属性测试：`undefined` vs `[]` vs 非空数组三态 |
| I-P2 | 后端 `DEFAULT_PERMS`、Web、小程序三份默认表集合相等 | `check-perms-contract --with-miniprogram` 9/9 | 仅默认表，不含自定义权限 | 属性测试/契约测试：随机权限集合三端判定一致 |
| I-P3 | UI 入口可见 ⇒ 对应后端接口不返回 403 | 角色探针、Hub 可见性测试 | 未穷举 224 个路由 | 路由-权限矩阵生成 + 属性测试 |
| I-P4 | 管理员拥有全部权限；非管理员不得通过角色缺失回退 admin | 权限探针、`DEFAULT_PERMS` | 动态角色变更窗口 | 模型检查：角色/权限/Token 版本状态机 |
| I-P5 | 改密/停用/改角色后旧 JWT 立即失效 | `token-revocation`、`batch9` | DB 异常时 fail-open（已批准） | 模型检查：吊销状态机；告警监控 |

## C. 会员卡与订单状态

| ID | 不变量 | 当前证据 | 缺口 | 建议方法 |
|---|---|---|---|---|
| I-C1 | 次数卡 `total_classes = remaining_classes + used_classes` | `card-classes-invariant-regression` | 退卡/转让/补课组合 | 属性测试：随机状态转移序列 |
| I-C2 | 已退款卡 `status='refunded'` 且剩余资产清零（次数=0 / 有效期=退款时刻） | 退卡测试 | 部分分支/历史脏数据 | 模型检查：卡状态机；属性测试 |
| I-C3 | 已支付订单才能发卡；退款必须回收对应卡权益 | 订单发卡/退款幂等测试 | 多卡订单、部分退款 | 属性测试：订单-卡-退款三方一致性 |
| I-C4 | 卡状态只能按合法迁移变化（active/expired/refunded/paused） | 分散在路由与生命周期工具 | 无集中状态机 | 模型检查：显式状态机 + 非法迁移反例 |

## D. 幂等、并发与原子性

| ID | 不变量 | 当前证据 | 缺口 | 建议方法 |
|---|---|---|---|---|
| I-I1 | 支付/退款/发卡/积分/签到重复请求不重复生效 | `batch9`、`order-benefits-idempotency`、`points` | 多进程/多实例并发 | 属性测试 + 并发模型 |
| I-I2 | `PUT /settings` 全量校验后单事务写入；失败不部分落库 | `round6 P3` | 大 payload/并发写 | 属性测试：随机合法/非法键组合 |
| I-I3 | 排课冲突检测与写入原子，不能双写同一场地/教练时段 | 排课冲突测试 | 并发窗口 | 模型检查：排课锁/事务边界 |
| I-I4 | 取消排期/撤销签到必须回滚课时、积分、收入结转 | `schedule-cancel-revert`、`deduction-count` | 跨表组合 | 属性测试：操作序列后账本守恒 |

## E. 数据一致性与生命周期

| ID | 不变量 | 当前证据 | 缺口 | 建议方法 |
|---|---|---|---|---|
| I-D1 | 积分余额 = 流水净额（按 clamp 语义），无僵尸余额 | `points-clamp-consistency`、`points-negative-net` | 过期/回收/删除活动组合 | 属性测试：随机积分操作序列 |
| I-D2 | 考勤、请假、扣课台账三账一致 | `leave-deduct-double-charge`、`attendance-trend` | 手工扣课/跨卡 | 属性测试 + 跨表守恒断言 |
| I-D3 | 无孤儿卡/孤儿订单/断裂 `order_id` | `data-consistency-check` 巡检 | 巡检是启发式，不是证明 | 属性测试：随机写入后巡检必须为 0 |
| I-D4 | 已删除/归档学员不出现在列表、预警、排课可选名单 | `deleted-student-exclusion`、`student-delete-release` | 新查询可能漏条件 | 属性测试：随机生命周期状态 + 查询矩阵 |

## F. 时间与 API 契约

| ID | 不变量 | 当前证据 | 缺口 | 建议方法 |
|---|---|---|---|---|
| I-T1 | 业务日期按 Asia/Shanghai 解释，不受宿主时区影响 | `process.env.TZ`、日期测试 | 无跨时区 CI 矩阵 | 属性测试：多时区进程下日期函数一致 |
| I-T2 | 月份/区间边界包含关系在各报表一致 | `accounting-policy`、`finance` 测试 | 闰年/跨年/时区边界 | 属性测试：随机时间戳与区间 |
| I-A1 | 所有错误响应走 `fail/safeFail` 信封，微信支付 FAIL 协议例外白名单 | `check-fail-contract` 13/13 | 新路由可能绕过 | 静态门禁 + 属性测试 |
| I-A2 | 默认口令用户除改密/profile 外全部返回 4031 | `batch7`、`phone-login-mcp` | 新公开路径 | 路由矩阵测试 |

## G. 部署与运行

| ID | 不变量 | 当前证据 | 缺口 | 建议方法 |
|---|---|---|---|---|
| I-Dep1 | 部署前巡检早于 dist 快照/停服；缺库阻断 | `data-consistency-gate-test` 14/14 | 真实生产库差异 | 运行时闸门测试 |
| I-Dep2 | 部署不得复用仍健康的旧进程 | `service-stop-gate-test` 5/5 | Windows 原生进程路径 | 跨平台运行时测试 |
| I-Dep3 | 写入/删除型验收必须显式确认目标库 | `verify-db-gate-test` 8/8 | 生产路径识别启发式 | 属性测试：路径分类边界 |

## 形式化优先级

1. **P0：I-M1~I-M5（退款/合同负债）** — 资金错误不可逆，优先做 TLA+/Alloy 模型与属性测试。
2. **P1：I-P1~I-P5（权限/吊销）** — 安全边界，做状态机模型与三端契约测试。
3. **P2：I-C1~I-C4（卡状态）** — 状态迁移清晰，适合模型检查。
4. 其余先做属性测试与反例搜索；全量证明不在当前技术栈承诺范围内。
