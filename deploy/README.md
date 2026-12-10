# Docker 一键部署（公网服务器）

> 本机快速体验请使用根目录 `bash deploy.sh`（免 Docker）；本文档面向 Linux 服务器正式上线。

## 方式一：GitHub Actions 自动部署（推荐）

1. 准备一台 Linux 服务器（如 Ubuntu 22.04/24.04，1 核 2G 起步），开通 SSH 访问。
2. 在仓库 `Settings → Secrets and variables → Actions` 新增 Secret：`SSH_PRIVATE_KEY`（填入可登录服务器的私钥）。
3. 进入仓库 **Actions → Deploy → Run workflow**，填写服务器公网 IP 或已解析的域名并运行。

工作流会自动安装 Docker（若缺失）、拉取代码、构建镜像并启动服务：勾选 **Automatic HTTPS** 且填写域名后访问 `https://<域名>/`，未勾选时访问 `http://<IP>:3001/`。后续再次运行即可平滑升级，SQLite 数据卷与上传文件均会保留。

## 方式二：命令行一键部署

```sh
./deploy/deploy.sh                          # 内网 / 纯 HTTP 模式
./deploy/deploy.sh --host app.example.com   # 公网域名：自动启用 Caddy HTTPS
```

| 参数 | 说明 |
|---|---|
| `--host HOST` | 公网域名或 IP；配合 HTTPS 自动签发证书 |
| `--no-https` | 纯 HTTP 模式，不启动 Caddy |
| `--port P` | 宿主机暴露端口（默认 `3001`） |
| `--fresh-db` | 重建空库（**会清空现有数据，慎用**） |

## 部署后信息与排查

- **访问地址**：`https://<host>/`（API 位于 `/api`，健康检查 `/api/health`）
- **数据与备份**：SQLite 与上传附件保存在 Docker 命名卷中；备份位于 `/data/backups`（建议配置 `BACKUP_OFFSITE_DIR` 挂载宿主机目录做异地备份）。
- **常用排查**：
  - 健康检查不过：运行 `docker compose logs -f app` 查看日志，并确认防火墙已放行 `3001`（HTTP）或 `80/443`（HTTPS）。
  - 裸 IP 签发 HTTPS 失败：Let's Encrypt 仅支持域名，裸 IP 请改用 `--no-https`。
  - 导出迁移数据：执行 `docker compose cp app:/data/data.db ./backup.db`（详见 [`../docs/常见问题FAQ.md`](../docs/常见问题FAQ.md)）。
