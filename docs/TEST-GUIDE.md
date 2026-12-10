# 测试与验收指南

> 面向开发者 / 部署者：改代码后或部署完成后，按本文验证系统各环节正常。
> 日常使用问题请看 [`使用手册.md`](使用手册.md) 与 [`常见问题FAQ.md`](常见问题FAQ.md)。

## 前置条件

| 工具 | 要求 |
|------|------|
| Node.js | >= 18（推荐 20 / 22） |
| Chrome / Chromium | Web 视觉与审计套件需要（Playwright 驱动，仅第三步用到） |

## 第一步：核心自动化回归（必跑，无需先启动服务）

| 命令 | 覆盖范围 | 预期结果 |
|------|----------|----------|
| `npm test` | 后端全量 **61 套回归套件**（支付幂等、退款回收、越权、时区、资金性质测试等，隔离临时库） | **61/61 套件通过，PASS 367 / FAIL 0** |
| `cd web-admin && npm run build` | 管理后台生产构建（Vite） | 零报错 |
| `cd web-admin && npm test` | 前端 **5 套自动化门禁**（多维表格、XLSX 导出、静态防回归含 CSP 校验、权限等价、API 导出面） | 5/5 套件全部 PASS |

> 后端测试使用独立临时数据库副本，不会污染 `backend/db/data.db`。

## 第二步：服务运行中冒烟与扩展验收（可选）

先启动服务：

```bash
bash start-all.sh
```

随后可执行：

- **快速冒烟**：`npm run smoke`（验证登录、看板、成员、订单、排期、报名、请假、沟通、反馈、权限核心链路）
- **扩展验收套件**：`npm run verify`（`tools/verify-all.mjs` 汇总约 20 个场景脚本；单跑某项可执行 `node tools/<套件名>.mjs`）

### 深浅色主题与视觉巡检（修改样式后推荐）

```bash
cd web-admin && npm run visual:sweep
```

或运行像素级深浅色审计：

```bash
CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  node tools/dark-mode-audit.mjs --theme dark
node tools/dark-mode-audit.mjs --theme light
```

## 第三步：人工走查清单

1. 打开 `http://localhost:3001`，使用演示管理员 `13800000001` / `123456` 登录（仅 `SEED_DEMO_DATA=1` 时存在）。
2. 逐页检查：工作台 → 排课 → 签到 → 成员 → 班级 → 销售 → 请假 → 家长沟通 → 反馈 → 员工 → 设置。
3. 顶栏切换「跟随系统 / 浅色 / 深色」三档主题，确认文字对比度与卡片层次清晰无违和。
4. 重点闭环：周期排课 → 批量点名 → 新建销售单自动开卡 → 会员卡暂停/恢复 → 请假审批 → 通知抽屉与导出确认。

## 常见问题排查

| 现象 | 处理 |
|------|------|
| 登录提示请求过于频繁 | 登录限流 100 次 / 15 分钟、全局限流 600 次 / 分钟，重启后端即复位 |
| 测试数据混乱想重置 | 删除 `backend/db/data.db*`，重新执行 `npm run init:db && npm run seed` |
| `better-sqlite3` 安装失败 | macOS 装 `xcode-select --install`；Linux 装 `apt install build-essential python3` |

## 相关文档

- [`使用手册.md`](使用手册.md)
- [`常见问题FAQ.md`](常见问题FAQ.md)
- [`部署上线说明.md`](部署上线说明.md)
- [`DESIGN.md`](DESIGN.md)
