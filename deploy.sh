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
  echo "[1/5] ❌ 未检测到 Node.js，请先安装 Node 22"
  exit 1
fi
NODE_VERSION=$(node -v | sed 's/v//' | cut -d. -f1)
if [ "$NODE_VERSION" -lt 22 ]; then
  echo "[1/5] ❌ Node.js 版本过低: $(node -v)，需要 Node 22+"
  exit 1
fi
echo "[1/5] ✓ Node.js 版本: $(node -v)"

# 2. 检查 .env
if [ ! -f .env ]; then
  echo "[2/5] ⚠️  未找到 .env，从模板创建..."
  cp .env.example .env
  echo "⚠️  请编辑 .env 填入 RAG_API_KEY 后重新运行: nano .env"
  echo "    然后执行: bash deploy.sh"
  exit 1
else
  echo "[2/5] ✓ .env 配置已存在"
fi

# 3. 安装依赖（如果没有 node_modules）
if [ ! -d node_modules ]; then
  echo "[3/5] 安装依赖..."
  npm install
else
  echo "[3/5] ✓ 依赖已安装"
fi

# 4. 构建生产版本
echo "[4/5] 构建生产版本..."
npm run build

# 5. 修复 Nitro 静态资源路径（关键！）
# Nitro SSR 模式下需要把 _nuxt 静态资源复制到 chunks/public/
if [ -d ".output/public/_nuxt" ]; then
  mkdir -p .output/server/chunks/public
  cp -rf .output/public/* .output/server/chunks/public/ 2>/dev/null
  echo "  ✓ 已复制 _nuxt 静态资源到 chunks/public"
fi

# 6. 启动服务（关键：--experimental-sqlite 激活 Node 22 内置 sqlite）
echo "[5/5] 启动服务..."

# 停掉旧进程
pkill -9 -f "node.*index.mjs" 2>/dev/null || true
sleep 1

mkdir -p uploads

# 从 .output 目录启动（Nitro 在此目录下找 public/_nuxt 静态资源）
cd .output
HOST=0.0.0.0 PORT=3000 NODE_ENV=production \
  nohup node --experimental-sqlite server/index.mjs > ../server.log 2>&1 &
cd ..
sleep 3

echo ""
echo "=========================================="
echo "  ✅ 部署完成！"
echo "=========================================="
echo "  访问地址: http://$(hostname -I 2>/dev/null | awk '{print $1}' || echo '你的服务器IP'):3000"
echo "  查看日志: tail -f server.log"
echo "  进程PID: $(pgrep -f 'node.*index.mjs' || echo '未知')"
echo "=========================================="
echo ""
echo "  💡 配置 80 端口访问（可选）:"
echo "    apt install -y nginx"
echo "    cat > /etc/nginx/sites-available/default << 'NGX'"
echo "    server {"
echo "        listen 80; root $(pwd)/.output/public;"
echo "        location / { try_files \$uri \$uri/ @node; }"
echo "        location @node {"
echo "            proxy_pass http://127.0.0.1:3000;"
echo "            proxy_set_header Host \$host;"
echo "            proxy_read_timeout 300s;"
echo "        }"
echo "    }"
echo "    NGX"
echo "    nginx -t && systemctl restart nginx"
echo "=========================================="
