# ADR-014（批次 16）：A01 六项会计口径裁决——确认现行实现，不新增口径变更

- 日期：2026-11-28
- 状态：已裁决（维持现行政策）
- 关联：A01、CHANGELOG 第六节

## 背景

`U5/U10/U12/U13/U14/U15` 是机构会计政策选择，不是纯技术问题。原审计把它们留作待裁决，代码里已分别落了某一口径，但没有显式决策记录。本 ADR 把"当前实现"转为"已确认政策"，避免后续维护者把并存的两套口径误当 bug 互相"修正"。

## 裁决

| 编号 | 议题 | 裁决（现行实现） | 代码锚点 |
|---|---|---|---|
| U5 | 跨期退款归属月份 | 收入按 `paid_at` 归原月；退款按 `last_refunded_at` 归退款发生月，不回改原月 | `backend/routes/finance.js:20,274-286`；`backend/routes/orders.js:1338-1354` |
| U10 | 赠送课时估值 | 不单独计价；当前仅赠送积分并记流水，不生成"赠送课时收入/负债" | `backend/routes/membership.js` 的赠送积分路径 |
| U12 | 试听课成本分摊 | 不做分摊；试听转化仅建学员/线索，成本留在当期运营口径 | `backend/routes/trial.js` 转化路径 |
| U13 | 合同负债定义 | 全期"已收净额 − 累计已结转"的时点存量，不加查询日期条件 | `backend/routes/finance.js:170-195` |
| U14 | 收入确认时点 | 按消课结转确认，`recognizedRevenue` 按 `recognized_at` 落区间 | `backend/routes/finance.js:173-178`；`backend/migrations/017_revenue_recognitions.js` |
| U15 | 两套口径并存 | 收付实现制 `revenue.gross/net/profit` 与权责发生制 `recognizedRevenue/contractLiability` 并存、互不覆盖 | `backend/routes/finance.js:227-231` |

## 理由

- U5 已与 summary / monthly / orders stats / by-product / by-sales 对齐；改成"退款回原月"会让同一笔业务在多张报表出现不同月份，属破坏性口径变更。
- U10/U12 若要做估值/分摊，必须先由机构确定赠课单价与试听成本归集规则，再回放历史单据；在没有规则时凭空估值会伪造财务事实。
- U13-U15 的并存是刻意设计：管理层看收付实现制现金流，财务看权责发生制负债；强行二选一会丢失一类决策信息。

## 防回归

- 新增 `backend/tests/accounting-policy-regression.cjs`（已登记 `run-all.cjs`）：8 项断言钉死 U5 的跨月归属、U13/U14 的结转区间、U15 的全期负债时点存量。
- 判别性：把 `REFUND_TS_SQL` 改回 `paid_at` 后，该套件 2 项变红（退款跑到原月），恢复后 8/8 PASS。

## 变更门槛

若机构后续选择不同政策（例如赠课计价、退款回原月、按直线法摊销负债），必须：
1) 修订本 ADR 并说明生效日期；2) 提供历史数据回放方案；3) 同步更新本回归套件与双端展示口径。不得只改某一处 SQL 造成新的口径分裂。
