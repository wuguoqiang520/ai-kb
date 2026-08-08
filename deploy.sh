#!/bin/bash
# 一键部署脚本：在服务器上执行，自动安装 Docker、构建并启动知识库服务
# 使用：bash deploy.sh
set -e

echo "=========================================="
echo "  知识库 Agent 服务 - 一键部署"
echo "=========================================="

# 1. 检查/安装 Docker
if ! command -v docker &> /dev/null; then
  echo "[1/5] 安装 Docker..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
  echo "✓ Docker 安装完成"
else
  echo "[1/5] ✓ Docker 已安装: $(docker --version)"
fi

# 2. 检查 docker compose 命令
COMPOSE_CMD="docker compose"
if ! $COMPOSE_CMD version &> /dev/null; then
  COMPOSE_CMD="docker-compose"
fi

# 3. 检查 .env 配置
if [ ! -f .env ]; then
  echo "[2/5] ⚠️  未找到 .env 文件，从模板创建..."
  cp .env.example .env
  echo "⚠️  请编辑 .env 填入 RAG_API_KEY 后重新运行本脚本：nano .env"
  echo "    然后执行: bash deploy.sh"
  exit 1
else
  echo "[2/5] ✓ .env 配置已存在"
fi

# 4. 构建镜像
echo "[3/5] 构建 Docker 镜像（首次较慢，约 3-5 分钟）..."
$COMPOSE_CMD build

# 5. 启动服务
echo "[4/5] 启动服务..."
$COMPOSE_CMD up -d

# 6. 状态与访问地址
echo "[5/5] 服务状态:"
$COMPOSE_CMD ps

PUBLIC_IP=$(curl -s --max-time 5 ifconfig.me || echo "你的服务器IP")
echo ""
echo "=========================================="
echo "  ✅ 部署完成！"
echo "=========================================="
echo "  访问地址: http://$PUBLIC_IP"
echo "  查看日志: $COMPOSE_CMD logs -f"
echo "  停止服务: $COMPOSE_CMD down"
echo "  重启服务: $COMPOSE_CMD restart"
echo "=========================================="
