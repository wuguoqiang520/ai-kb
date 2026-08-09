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
    strict: true
  },
  nitro: {
    // esbuild 无法打包 node:sqlite 实验性内置模块，标记为外部依赖
    esbuild: {
      options: {
        external: ['node:sqlite']
      }
    },
    storage: {
      fs: {
        driver: 'fs',
        // Nitro fs.storage base 也在构建时固定，用相对路径即可
        // 运行时通过 UPLOAD_DIR 环境变量覆盖 runtimeConfig.uploadDir
        base: './uploads'
      }
    },
    hooks: {
      'compiled': async (nitro) => {
        const fs = await import('node:fs')
        const path = await import('node:path')
        const src = path.join(nitro.options.output.publicDir, '_nuxt')
        const dest = path.join(nitro.options.output.dir, 'server', 'chunks', 'public', '_nuxt')
        console.log(`[Nitro Hook] publicDir=${nitro.options.output.publicDir}, outputDir=${nitro.options.output.dir}`)
        console.log(`[Nitro Hook] src=${src}, dest=${dest}`)
        if (fs.existsSync(src)) {
          // 始终覆盖，避免旧构建残留
          const destParent = path.dirname(dest)
          if (fs.existsSync(dest)) {
            fs.rmSync(dest, { recursive: true, force: true })
          }
          fs.mkdirSync(destParent, { recursive: true })
          fs.cpSync(src, dest, { recursive: true })
          console.log(`✅ Nitro: 已复制 _nuxt 到 ${dest}`)
        } else {
          console.warn(`⚠️ [Nitro Hook] _nuxt 源目录不存在: ${src}`)
        }
      }
    }
  },
  vite: {
    server: {
      allowedHosts: true
    }
  },
  // runtimeConfig 中的值在构建时序列化，运行时可通过环境变量覆盖
  // 覆盖格式：NUXT_<KEY_UPPERCASE>，如 NUXT_UPLOADDIR
  // 同时支持 UPLOAD_DIR 环境变量作为兜底（通过 resolveUploadDir 处理）
  runtimeConfig: {
    uploadDir: resolveUploadDir(process.env.NUXT_UPLOADDIR || process.env.UPLOAD_DIR || './uploads'),
    rag: {
      provider: 'tokenrhythm',
      endpoint: 'http://localhost:11434',
      model: 'llama2',
      apiKey: ''
    },
    public: {
      maxFileSize: 50 * 1024 * 1024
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
