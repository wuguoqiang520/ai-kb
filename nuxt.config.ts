// Nuxt 3 项目配置文件
// 定义服务端运行时配置、应用元信息、构建选项等
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const resolveUploadDir = (p: string | undefined) => {
  if (!p) return path.resolve(__dirname, './uploads')
  return path.isAbsolute(p) ? p : path.resolve(__dirname, p)
}

export default defineNuxtConfig({
  compatibilityDate: '2025-01-01',
  devtools: { enabled: true },
  typescript: {
    strict: true // 开启 TypeScript 严格模式，类型检查更严格
  },
  // Nitro 是 Nuxt 的服务端引擎，负责 SSR / API 路由 / 静态生成
  nitro: {
    // node:sqlite 是 Node 22 内置模块，vectorStore 纯 TS 无外部依赖
    storage: {
      // 配置文件系统存储驱动，base 指向上传目录
      // 用于存储上传的文件及相关数据（记录、向量索引等）
      fs: {
        driver: 'fs',
        base: './uploads'
      }
    },
    // 生产构建时把 .output/public 静态资源合并到 .output/server/chunks/public
    // 避免 Nitro SSR 模式下找不到 _nuxt/*.js 文件导致 500 错误
    hooks: {
      'compiled': async (nitro) => {
        const fs = await import('node:fs')
        const path = await import('node:path')
        const src = path.join(nitro.options.output.publicDir, '_nuxt')
        const dest = path.join(nitro.options.output.dir, 'chunks', 'public', '_nuxt')
        if (fs.existsSync(src) && !fs.existsSync(dest)) {
          fs.mkdirSync(path.dirname(dest), { recursive: true })
          fs.cpSync(src, dest, { recursive: true })
          console.log('✅ Nitro: 已复制 _nuxt 静态资源到 chunks/public')
        }
      }
    }
  },
  // Vite dev server 配置：允许内网穿透域名访问（localtunnel/cpolar 等）
  // 仅 dev 环境生效，生产构建（nuxt build）不受影响
  vite: {
    server: {
      allowedHosts: true
    }
  },
  // 运行时配置：服务端可通过 useRuntimeConfig() 读取
  // - uploadDir: 上传文件的存储目录（同时是 SQLite 与向量存储的持久化目录）
  // - rag: RAG（检索增强生成）相关配置，从环境变量读取
  // - public.maxFileSize: 前端可访问的最大文件上传限制（50MB）
  runtimeConfig: {
    uploadDir: resolveUploadDir(process.env.UPLOAD_DIR || './uploads'),
    rag: {
      provider: process.env.RAG_PROVIDER || 'mock',       // LLM 提供商：mock | ollama | openai | tokenrhythm
      endpoint: process.env.RAG_ENDPOINT || 'http://localhost:11434', // LLM 服务地址
      model: process.env.RAG_MODEL || 'llama2',            // 使用的模型名称
      apiKey: process.env.RAG_API_KEY || ''                // LLM API 密钥
    },
    public: {
      maxFileSize: 50 * 1024 * 1024 // 50MB — 前端可读取的文件大小上限
    }
  },
  app: {
    head: {
      title: '知识库 - Knowledge Base', // 浏览器标签页标题
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' }
      ]
    }
  },
  css: ['~/assets/css/main.css'] // 全局样式入口
})
