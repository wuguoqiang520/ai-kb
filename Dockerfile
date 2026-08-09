# 多阶段构建：构建阶段 + 运行阶段，镜像体积从 ~1G 降到 ~300M
# 使用 Node 22 Alpine（node:sqlite 需要 Node 22+，ARM/x86 通用）

# ============ Stage 1: 构建阶段 ============
FROM node:22-alpine AS builder
WORKDIR /app

# 先拷依赖文件，利用 Docker 缓存层加速重建
COPY package*.json ./
RUN npm ci

# 拷源码并构建 Nuxt 项目
COPY . .
RUN npm run build

# ============ Stage 2: 运行阶段 ============
# Nuxt 3 构建产物(.output)自包含所有依赖，运行阶段只需 node + .output
FROM node:22-alpine AS runner
WORKDIR /app

# 只拷贝构建产物，丢弃 node_modules / 源码，镜像最小化
COPY --from=builder /app/.output ./.output

# 创建上传目录（持久化数据会挂载到这里：SQLite + 向量库 + 上传文件）
RUN mkdir -p /app/uploads

EXPOSE 3000

# 环境变量
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV UPLOAD_DIR=/app/uploads

# 启动 Nuxt 服务（node:sqlite 需要 --experimental-sqlite 标志）
CMD ["node", "--experimental-sqlite", ".output/server/index.mjs"]
