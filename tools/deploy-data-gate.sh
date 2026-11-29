#!/bin/bash
# 部署前只读数据巡检闸门（A05 / GT-07）
#
# 从 deploy.sh 抽出为独立可执行脚本，目的有二：
#   1) deploy.sh 与判别性测试执行的是同一份运行时代码，不再靠「静态文本匹配」假装接线；
#   2) 可单独对隔离库验证 warn / strict / 缺库三种退出码，不影响真实部署。
#
# 约定：调用方 cwd 必须是项目根；DB_PATH 通过环境变量传入。
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BOLD='\033[1m'
NC='\033[0m'

MODE="${DATA_CHECK:-warn}"
case "$MODE" in
  warn|strict) ;;
  *) echo -e "${YELLOW}✗ DATA_CHECK 只接受 warn 或 strict，收到：${MODE}${NC}"; exit 1 ;;
esac

if [ ! -f tools/data-consistency-check.js ]; then
  echo -e "${YELLOW}⚠ 未找到 tools/data-consistency-check.js，跳过巡检（请检查部署包完整性）${NC}"
  exit 0
fi

echo -e "\n${BOLD}━━━ [2.5/4] 数据一致性巡检（${MODE}） ━━━${NC}"
CHECK_ARGS=""
if [ "$MODE" = "strict" ]; then CHECK_ARGS="--strict"; fi
# shellcheck disable=SC2086
if node tools/data-consistency-check.js $CHECK_ARGS; then
  CHECK_CODE=0
else
  CHECK_CODE=$?
fi

if [ "$CHECK_CODE" -eq 2 ]; then
  echo -e "${YELLOW}✗ 数据库不存在或不可读（DB_PATH=${DB_PATH:-backend/db/data.db}），终止部署${NC}"
  exit "$CHECK_CODE"
fi
if [ "$CHECK_CODE" -eq 1 ] && [ "$MODE" != "strict" ]; then
  echo -e "${YELLOW}⚠ 巡检发现异常，但 DATA_CHECK=warn：继续部署；请用 DATA_CHECK=strict 复核${NC}"
  exit 0
fi
if [ "$CHECK_CODE" -ne 0 ]; then
  echo -e "${YELLOW}✗ 巡检未通过（exit=${CHECK_CODE}），终止部署；旧服务与旧产物均未被改动${NC}"
  exit "$CHECK_CODE"
fi
echo -e "${GREEN}✓ 数据一致性巡检通过${NC}"
exit 0
