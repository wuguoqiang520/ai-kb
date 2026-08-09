#!/bin/bash
# 一键部署脚本：在服务器上执行，直接用 Node 22 运行（无需 Docker）
# 使用：bash deploy.sh
set -e

echo "=========================================="
echo "  知识库 Agent 服务 - 一键部署"
echo "=========================================="

APP_DIR=$(cd "$(dirname "$0")" && pwd)
cd "$APP_DIR"

# 1. 检查 Node.js
if ! command -v node &> /dev/null; then
  echo "[1/6] ❌ 未检测到 Node.js，请先安装 Node 22"
  exit 1
fi
NODE_VERSION=$(node -v | sed 's/v//' | cut -d. -f1)
if [ "$NODE_VERSION" -lt 22 ]; then
  echo "[1/6] ❌ Node.js 版本过低: $(node -v)，需要 Node 22+"
  exit 1
fi
echo "[1/6] ✓ Node.js 版本: $(node -v)"

# 2. 检查 .env
if [ ! -f .env ]; then
  echo "[2/6] ⚠️  未找到 .env，从模板创建..."
  cp .env.example .env
  echo "⚠️  请编辑 .env 填入 RAG_API_KEY 后重新运行: nano .env"
  echo "    然后执行: bash deploy.sh"
  exit 1
else
  echo "[2/6] ✓ .env 配置已存在"
fi

# 3. 加载 .env 环境变量
echo "[3/6] 加载 .env 环境变量..."
set -a
source .env
set +a
export UPLOAD_DIR="${UPLOAD_DIR:-$APP_DIR/uploads}"
export RAG_API_KEY="${RAG_API_KEY:-}"
export RAG_PROVIDER="${RAG_PROVIDER:-tokenrhythm}"
export RAG_ENDPOINT="${RAG_ENDPOINT:-http://localhost:11434}"
export RAG_MODEL="${RAG_MODEL:-llama2}"
echo "  ✓ UPLOAD_DIR=$UPLOAD_DIR"
echo "  ✓ RAG_PROVIDER=$RAG_PROVIDER"
echo "  ✓ RAG_API_KEY=${RAG_API_KEY:0:10}..."

# 4. 安装依赖
if [ ! -d node_modules ]; then
  echo "[4/6] 安装依赖..."
  npm install
else
  echo "[4/6] ✓ 依赖已安装"
fi

# 5. 构建生产版本
echo "[5/6] 构建生产版本..."
rm -rf .output
npm run build

# 6. 启动服务
echo "[6/6] 启动服务..."
pkill -9 -f "node.*index.mjs" 2>/dev/null || true
sleep 1

mkdir -p "$UPLOAD_DIR"

cd .output
HOST=0.0.0.0 PORT=3000 NODE_ENV=production \
  nohup node --experimental-sqlite server/index.mjs > ../server.log 2>&1 &
cd ..
sleep 3

# 验证
STATUS=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/)
if [ "$STATUS" = "200" ]; then
  echo "  ✓ 服务启动成功（HTTP $STATUS）"
else
  echo "  ⚠️  服务可能未完全启动，日志如下:"
  tail -10 server.log
fi

echo ""
echo "=========================================="
echo "  ✅ 部署完成！"
echo "=========================================="
echo "  访问地址: http://$(hostname -I 2>/dev/null | awk '{print $1}' || echo '你的服务器IP')"
echo "  查看日志: tail -f server.log"
echo "  进程PID: $(pgrep -f 'node.*index.mjs' || echo '未知')"
echo "  停止服务: pkill -f 'node.*index.mjs'"
echo "=========================================="