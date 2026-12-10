# 常见问题 FAQ

> 面向非技术用户与运维人员：按阶段查找对应问题，无需从头通读。

- [一、安装与启动](#一安装与启动)
- [二、日常使用](#二日常使用)
- [三、数据与备份](#三数据与备份)
- [四、迁移与升级](#四迁移与升级)
- [五、正式上线与排障](#五正式上线与排障)

---

## 一、安装与启动

**Q1：完全不懂技术，能跑起来吗？**  
可以。安装 [Node.js](https://nodejs.org)（>= 18，推荐 20/22），下载并解压本项目后，在项目文件夹打开终端执行 `bash deploy.sh`，等待 1–3 分钟后访问 `http://localhost:3001` 即可。

**Q2：`npm install` 卡住或报错？**  
切换国内镜像后重试：`npm config set registry https://registry.npmmirror.com && bash deploy.sh`。

**Q3：`better-sqlite3` 编译失败？**  
安装本机编译工具后重跑 `bash deploy.sh`：
- **macOS**：`xcode-select --install`
- **Ubuntu / Debian**：`sudo apt install build-essential python3`
- **Windows**：安装 Visual Studio Build Tools（勾选 C++ 桌面开发）

**Q4：端口 3001 被占用？**  
先运行 `bash stop-all.sh`，或更换端口启动：`PORT=3002 bash start-all.sh`。

**Q5：`deploy.sh` 和 `start-all.sh` 有什么区别？**  
- `bash deploy.sh`：安装依赖 + 建库迁移 + 构建前端 + 启动（首次部署或升级后使用）。
- `bash start-all.sh`：日常快速启动；`bash stop-all.sh`：停止服务。

---

## 二、日常使用

**Q6：初始账号是什么？**  
运行 `SEED_DEMO_DATA=1 bash deploy.sh` 会灌入演示账号：管理员 `13800000001` / `123456`、教练 `13800000011` / `123456`。正式部署不带该参数时，终端会打印一次性随机管理员密码，登录后请在「系统设置 → 账号安全」修改。

**Q7：忘记管理员密码了怎么办？**  
**切勿直接删除正式数据库或运行 `npm run seed`（会清空全库）**。在项目根目录运行 `node backend/db/create-admin.js` 即可重置或创建管理员账号。

**Q8：如何清空演示数据、重新录入自己的机构？**  
删除 `backend/db/data.db*` 后运行 `npm run init:db`（仅建表不灌演示数据），再运行 `node backend/db/create-admin.js` 创建管理员并重启服务即可。

**Q9：如何创建教练与家长账号？**  
- **教练**：在「团队管理 → 员工」添加员工并填写手机号，系统自动开通登录账号。
- **家长**：在「学员档案」绑定家长手机号即可。纯 Web 部署由管理员代为登记与发通知；购买小程序扩展后家长可自助登录查看。

**Q10：时效卡、次数卡、停卡顺延怎么算？**  
- **时效卡**（月/季/年卡）：按到期日计算权益，请假可按设置规则顺延天数。
- **次数卡**：按剩余课时扣减，每次点名扣 1 次。
- **停卡**：在成员详情中暂停会员卡后，恢复时自动按暂停天数顺延到期日。

**Q11：能把「老师 / 学员」改成「教练 / 会员」吗？**  
可以。在「系统设置 → 机构信息」中自定义全站称呼，保存后全系统即时生效。

**Q12：如何让服务 7×24 小时后台运行并开机自启？**  
```bash
npm install -g pm2
cd backend && pm2 start server.js --name starclass && pm2 startup && pm2 save
```

---

## 三、数据与备份

**Q13：数据存在哪里？会上传云端吗？**  
所有业务数据均保存在本地单文件 `backend/db/data.db`，上传附件保存在 `backend/uploads/`，无任何云端依赖或数据外传。

**Q14：如何备份与恢复？**  
- **自动备份**：每日自动保存至 `backend/db/backups/`（容器内 `/data/backups`），支持在 Web 后台「系统设置」一键下载。
- **手动备份**：运行 `bash tools/backup.sh`（不要在服务运行中直接 `cp data.db`）。
- **恢复**：停服后将备份文件覆盖回 `backend/db/data.db`，再运行 `bash start-all.sh`。

---

## 四、迁移与升级

**Q15：换电脑或迁到云服务器需要拷什么？**  
只需要新机拉取代码跑通 `bash deploy.sh` 后，停服并将旧机的备份快照（覆盖 `backend/db/data.db`）和 `backend/uploads/` 拷回原位置，重启即可。

**Q16：如何升级到新版本？**  
建议先做一次备份，然后执行 `git pull && bash deploy.sh`。数据库迁移为幂等执行，不会覆盖已有业务数据。

---

## 五、正式上线与排障

**Q17：一定要买云服务器吗？**  
仅在店内电脑使用可零成本本机运行；若需多设备或校外访问，推荐 1 核 2G 云服务器配合 Docker 一键部署（见 [`部署上线说明.md`](部署上线说明.md)）。

**Q18：不买微信小程序能正常用吗？**  
完全可以。Web 管理后台包含招生、排课、考勤、请假、通知、销售、薪资与 Excel 导出全部核心功能，三端小程序仅作移动端可选商业扩展（授权咨询请在 [Issues](https://github.com/Hoodas101/starclass/issues) 留言）。

**Q19：常见报错排查**  
- **启动失败**：执行 `tail -50 backend.log` 查看日志；常见原因为端口被占（见 Q4）或依赖缺失（重跑 `bash deploy.sh`）。
- **页面改了没生效**：需执行 `cd web-admin && npm run build` 并强制刷新浏览器。
- **频繁提示 401 重新登录**：检查是否每次重启都变更了 `JWT_SECRET`，生产环境应固定该环境变量。
- **运行自检**：`curl http://localhost:3001/api/health` 查看健康状态；`npm test` 运行 61 套后端回归（367 项断言）确认环境正常。

---

## 相关文档

- [`使用手册.md`](使用手册.md) · [`部署上线说明.md`](部署上线说明.md) · [`TEST-GUIDE.md`](TEST-GUIDE.md)
