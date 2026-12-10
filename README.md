# 星课 StarClass · 教培 / 健身机构一体化管理系统

[![CI](https://github.com/Hoodas101/starclass/actions/workflows/ci.yml/badge.svg)](https://github.com/Hoodas101/starclass/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**开源、可自托管的机构教务与经营系统**：招生线索、排课、点名考勤、学员会员卡、订单收款、家校沟通、教练薪资，全在一个后台里完成。

[快速开始](#快速开始) · [功能一览](#功能一览) · [界面预览](#界面预览) · [文档中心](#文档中心) · [English](#english)

> **为什么选择星课？**
> - **零年费、不限规模**：同类 SaaS 通常 ¥499–2,099/年，星课一次部署终身免费，不限学员数与门店数。
> - **数据 100% 归己**：单文件 SQLite 数据库，无云依赖、无独立数据库运维，员工离职带不走客户与账目。
> - **低门槛运行**：一台普通电脑或 1 核 2G 服务器即可长期稳定运行。

---

## 快速开始

### 1. 本机 30 秒体验

需要 Node.js >= 18（推荐 20 / 22）。没有 Git 也可以直接从右侧 [**Releases**](../../releases/latest) 下载内置前端构建产物的压缩包，解压后执行下方命令：

```bash
git clone https://github.com/Hoodas101/starclass.git && cd starclass

bash deploy.sh                     # 正式使用：仅建 1 个管理员，随机口令在终端打印一次
SEED_DEMO_DATA=1 bash deploy.sh    # 先看效果：额外灌入演示数据（账号 13800000001 / 123456）
```

启动后访问 **<http://localhost:3001>**（后端 API 位于 `/api`，健康检查 `/api/health`）。部署脚本还会自动在桌面生成「星课 StarClass」快捷入口，双击即可启动并打开。

> **安全提示**：正式上线前请在「系统设置 → 账号安全」修改初始密码。

### 2. 云服务器部署（Docker + 自动 HTTPS）

```bash
./deploy/deploy.sh --host app.yourdomain.com   # 内网环境改用 --no-https
```

单容器交付（API + 管理后台同端口），SQLite 数据存入数据卷、跨升级自动保留。也支持在 GitHub Actions 中点击 **Deploy → Run workflow** 自动部署，详见 [`deploy/README.md`](deploy/README.md)。

---

## 功能一览

| 模块 | 核心能力 |
|---|---|
| 📊 数据看板 | 收入趋势、签单排名、到场率、续期预警 |
| 🗓️ 排课管理 | 周视图 / 列表、重复排课、冲突检测、公开报名、补课与调课 |
| ✅ 考勤点名 | 一键点名、签到统计、缺席自动通知、迟到扣/计积分 |
| 👥 学员档案 | 学员与家长档案、多孩绑定、会员卡暂停/恢复、续费提醒 |
| 💬 家校沟通 | 站内通知、反馈回复、教练课后点评 |
| 💰 销售与财务 | 开卡自动激活权益、批量导入、自定义退费、财务汇总 |
| 🧾 教练薪资 | 按课时 / 人头 / 混合计费，规则可视化配置 |
| ⚙️ 灵活定制 | 全站称呼替换（老师/教练、学员/会员）、表格列配置、浅色/深色/跟随系统主题 |

**可选商业扩展**：家长 / 教练 / 管理三端微信小程序（41 页）不随本仓库开源；后端 API 已预留微信登录、支付与订阅消息接口，购买部署授权后即可对接。咨询请在 [Issues](https://github.com/Hoodas101/starclass/issues) 留言（中文即可）。

---

## 界面预览

**浅色模式**

| 登录 | 数据看板 | 排课管理 |
|---|---|---|
| ![登录](docs/screenshots/01-login.png) | ![看板](docs/screenshots/02-dashboard.png) | ![排课](docs/screenshots/03-schedule.png) |

| 点名签到 | 成员档案 | 订单管理 |
|---|---|---|
| ![签到](docs/screenshots/04-checkin.png) | ![成员](docs/screenshots/05-students.png) | ![订单](docs/screenshots/07-orders.png) |

**深色模式**

| 数据看板 | 排课管理 |
|---|---|
| ![深色看板](docs/screenshots/10-dark-dashboard.png) | ![深色排课](docs/screenshots/11-dark-schedule.png) |

更多截图见 [`docs/screenshots/`](docs/screenshots/)。

---

## 技术与安全

| 层级 | 技术栈与说明 | 目录 |
|---|---|---|
| Web 后台 | Vue 3 + Element Plus + ECharts + Vite，由后端同端口（`:3001`）静态托管 | `web-admin/` |
| 后端服务 | Node.js + Express + better-sqlite3（WAL 模式），内置幂等迁移与每日自动备份 | `backend/` |
| 自动化测试 | 后端 **61 套回归测试（367 项断言）** + 前端 **5 套门禁**，Node 18 / 20 / 22 CI 全绿 | `npm test` |

- **安全机制**：JWT `token_version` 实时吊销、角色与细粒度权限隔离、bcrypt 密码存储、资金操作事务串行化与审计日志；未配置密钥时自动生成并持久化随机密钥；内置 CSP 安全头、Gzip 压缩与分级限流。
- **接口约定**：所有接口统一返回 `{ code, data, message }`，`code === 0` 为成功。业务校验失败以 `body.code` 为准（HTTP 状态码为 200），仅限流（429）、鉴权（401/403）和未捕获异常（500）返回对应 HTTP 状态码。

---

## 日常运维与常用命令

```bash
bash start-all.sh              # 日常启动
bash stop-all.sh               # 停止服务
git pull && bash deploy.sh     # 平滑升级（不影响已有数据）
tail -50 backend.log           # 查看运行日志

npm test                       # 后端全量回归（隔离测试库）
cd web-admin && npm test       # 前端自动化门禁
npm run smoke                  # 冒烟测试（需服务运行中）
```

- **数据备份**：Web 后台支持一键下载备份，也可执行 `sqlite3 backend/db/data.db ".backup 'backup-$(date +%F).db'"`。
- **7×24 守护**：推荐使用 pm2：`npm i -g pm2 && cd backend && pm2 start server.js --name starclass && pm2 save`。

---

## 常见问题

| 问题 | 解决方法 |
|---|---|
| 依赖编译失败？ | macOS 执行 `xcode-select --install`；Linux 执行 `apt install build-essential python3` |
| 端口被占用？ | 先运行 `bash stop-all.sh`，或指定端口 `PORT=3002 bash start-all.sh` |
| 忘记管理员密码？ | 运行 `node backend/db/create-admin.js` 重置（**切勿运行 `npm run seed`，会清空演示库**） |
| 换机迁移数据？ | 运行 `bash tools/backup.sh` 生成快照，连同 `backend/uploads/` 一起拷走 |
| 不买小程序能用吗？ | 可以，Web 后台包含全部核心功能，小程序仅作移动端可选扩展 |

---

## 文档中心

| 文档 | 内容 |
|---|---|
| [`docs/使用手册.md`](docs/使用手册.md) | 各角色日常操作流程（招生 → 排课 → 考勤 → 续费） |
| [`docs/常见问题FAQ.md`](docs/常见问题FAQ.md) | 安装、使用、迁移与排障大全 |
| [`docs/部署上线说明.md`](docs/部署上线说明.md) | 公网部署、域名 HTTPS 与数据备份 |
| [`deploy/README.md`](deploy/README.md) | Docker 一键部署指南 |
| [`docs/TEST-GUIDE.md`](docs/TEST-GUIDE.md) | 自动化回归测试与验收说明 |
| [`docs/DESIGN.md`](docs/DESIGN.md) | 设计规范（色彩、字体与组件） |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) | 贡献指南、安全策略与版本记录 |

---

## 打赏支持

如果星课帮到了你，点个 Star、提个 Issue，或者请作者喝杯咖啡都是很大的支持：

<p align="center">
  <img src="docs/donate-wechat.png" alt="微信打赏" width="200">&nbsp;&nbsp;
  <img src="docs/donate-alipay.jpg" alt="支付宝打赏" width="200">
</p>

海外朋友可通过 [GitHub Sponsors](https://github.com/sponsors/Hoodas101) 赞助。

---

## English

**StarClass** is a free, self-hosted management system for training and fitness studios — covering leads, class scheduling, attendance, memberships, orders, parent communication, and instructor payroll in one app. Built with Vue 3, Express, and a single-file SQLite database (no cloud dependencies, no annual fees).

```bash
git clone https://github.com/Hoodas101/starclass.git && cd starclass
SEED_DEMO_DATA=1 bash deploy.sh   # installs deps, seeds demo data, builds & starts
```

Open <http://localhost:3001> (demo login: `13800000001` / `123456`). For production without demo data, run `bash deploy.sh` (prints a one-time random admin password) or deploy via Docker with `./deploy/deploy.sh --host app.yourdomain.com`. The UI and docs are currently in Chinese.

---

## License

[MIT](LICENSE)
