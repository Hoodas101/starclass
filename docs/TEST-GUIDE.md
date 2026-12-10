# 测试与验收指南

> 面向开发者与部署者：改代码或部署完成后，按以下步骤验证系统各链路正常。

## 1. 自动化回归（无需启动服务）

| 命令 | 覆盖范围 | 预期结果 |
|---|---|---|
| `npm test` | 后端 **61 套回归套件**（支付幂等、退款回收、越权、时区、资金不变量，使用隔离临时库） | 61/61 通过（367 项断言） |
| `cd web-admin && npm run build` | 管理后台生产构建（Vite） | 零报错 |
| `cd web-admin && npm test` | 前端 **5 套自动化门禁**（多维表格、XLSX 导出、静态安全与 CSP、权限等价、API 导出面） | 5/5 通过 |

## 2. 冒烟与视觉巡检（需服务运行中）

先执行 `bash start-all.sh` 启动服务：

- **快速冒烟**：`npm run smoke`（覆盖登录、看板、成员、订单、排期、报名、请假、沟通与权限主链路）
- **扩展验收**：`npm run verify`（运行 `tools/verify-all.mjs` 汇总场景脚本）
- **深浅色视觉审计**（修改前端样式后推荐）：
  ```bash
  cd web-admin && npm run visual:sweep
  # 或像素级深浅色对比审计：
  CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
    node tools/dark-mode-audit.mjs --theme dark
  node tools/dark-mode-audit.mjs --theme light
  ```

## 3. 人工走查清单

1. 访问 `http://localhost:3001`（若灌入了演示数据，可用 `13800000001` / `123456` 登录）。
2. 依次检查核心页面与顶栏「跟随系统 / 浅色 / 深色」主题切换，确认对比度正常。
3. 验证闭环：周期排课 → 批量点名 → 新建销售单自动开卡 → 会员卡暂停/恢复 → 请假审批 → Excel 导出确认。

相关文档：[`使用手册.md`](使用手册.md) · [`部署上线说明.md`](部署上线说明.md) · [`常见问题FAQ.md`](常见问题FAQ.md) · [`DESIGN.md`](DESIGN.md)
