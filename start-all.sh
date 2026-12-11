#!/bin/bash
# ========================================
#  教务系统一键启动（后端 + 管理端）
#  私有化部署 · 本地运行
# ========================================

GREEN='\033[0;32m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

echo -e "${BOLD}${CYAN}"
echo "  ╔═══════════════════════════════════════════════╗"
echo "  ║       教务系统 — 一键启动                      ║"
echo "  ║       Node.js + Express + SQLite              ║"
echo "  ╚═══════════════════════════════════════════════╝"
echo -e "${NC}"

set -e

cd "$(dirname "$0")"

# ─── 0. 环境与依赖检查 ───
if ! command -v node >/dev/null 2>&1; then
  echo "✗ 未检测到 Node.js，请先安装（>= 20）：https://nodejs.org"
  exit 1
fi
NODE_MAJOR=$(node -e 'console.log(process.versions.node.split(".")[0])')
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "✗ 当前 Node $(node -v) 过低，要求 >= 20。请升级后重试：https://nodejs.org"
  exit 1
fi

if [ ! -d "backend/node_modules" ]; then
  echo -e "\n${BOLD}━━━ 安装后端依赖 ━━━${NC}"
  (cd backend && npm install --no-audit --no-fund)
fi
if [ ! -f "web-admin/dist/index.html" ] || [ "${DEV_WEB:-0}" = "1" ]; then
  if [ ! -d "web-admin/node_modules" ]; then
    echo -e "\n${BOLD}━━━ 安装管理端依赖 ━━━${NC}"
    (cd web-admin && npm install --no-audit --no-fund)
  fi
fi

# ─── 1. 初始化数据库（如果不存在）───
if [ ! -f "backend/db/data.db" ]; then
  echo -e "\n${BOLD}━━━ 初始化数据库 ━━━${NC}"
  cd backend
  node db/init.js
  node db/seed.js
  cd ..
else
  echo -e "\n${GREEN}✓ 数据库已存在${NC}"
fi

# ─── 1.5 构建管理端单入口（仅缺少构建产物或已有前端依赖且源码更新时构建）───
if [ ! -f "web-admin/dist/index.html" ]; then
  echo -e "\n${BOLD}━━━ 构建管理端（单入口 :3001 可用）━━━${NC}"
  (cd web-admin && npm run build)
elif [ -d "web-admin/node_modules" ] && [ -n "$(find web-admin/src -newer web-admin/dist/index.html -print -quit 2>/dev/null)" ]; then
  echo -e "\n${BOLD}━━━ 重建管理端（检测到源码更新）━━━${NC}"
  (cd web-admin && npm run build)
else
  echo -e "\n${GREEN}✓ 管理端构建产物已就绪${NC}"
fi

# ─── 2. 启动后端 ───
echo -e "\n${BOLD}━━━ 启动后端服务 ━━━${NC}"
# 开发调试不设 production；统一走 service.sh 的跨平台启动与二次健康确认。
export NODE_ENV=development
export PORT="${PORT:-3001}"
if ! bash tools/service.sh start; then
  echo "✗ 后端启动失败，请查看 backend.log / backend.err.log"
  exit 1
fi
echo "  → http://localhost:${PORT}"

# ─── 3. 启动管理端 ───
echo -e "\n${BOLD}━━━ 启动管理端 ━━━${NC}"
USE_SINGLE_ENTRY=1
if [ -d "web-admin/node_modules" ] && command -v lsof >/dev/null 2>&1 && ! lsof -ti :3000 >/dev/null 2>&1; then
  USE_SINGLE_ENTRY=0
  cd web-admin
  nohup npm run dev > ../webadmin.log 2>&1 &
  echo $! > ../webadmin.pid
  echo -e "${GREEN}✓ 管理端已启动 (PID: $(cat ../webadmin.pid))${NC}"
  echo "  → http://localhost:3000"
else
  echo -e "${GREEN}✓ 使用后端托管的构建产物：http://localhost:${PORT} （管理端单入口）${NC}"
fi

# ─── 完成 ───
echo -e "\n${BOLD}${CYAN}"
echo "  ╔═══════════════════════════════════════════════╗"
echo "  ║  ✅ 全部服务已就绪！                           ║"
echo "  ║                                               ║"
if [ "$USE_SINGLE_ENTRY" -eq 1 ]; then
echo "  ║  🖥️ 管理端：http://localhost:${PORT}（单入口）     ║"
else
echo "  ║  🖥️ 管理端：http://localhost:3000              ║"
fi
echo "  ║  ⚙️ 后端API：http://localhost:${PORT}             ║"
echo "  ║                                               ║"
echo "  ║  🛑 停止所有服务：bash stop-all.sh             ║"
echo "  ╚═══════════════════════════════════════════════╝"
echo -e "${NC}"
