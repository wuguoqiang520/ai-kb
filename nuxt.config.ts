// Nuxt 3 项目配置文件
// 定义服务端运行时配置、应用元信息、构建选项等

export default defineNuxtConfig({
  compatibilityDate: '2025-01-01',
  devtools: { enabled: false },
  typescript: {
    strict: true
  },
  nitro: {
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

        // 复制动态导入的依赖（pdfjs-dist / mammoth）到 .output/server/node_modules/
        // 注意：必须复制到 server/node_modules，因为服务端 chunk 从该目录向上解析依赖
        const projectRoot = path.resolve(nitro.options.rootDir)
        const outputNodeModules = path.join(nitro.options.output.dir, 'server', 'node_modules')
        fs.mkdirSync(outputNodeModules, { recursive: true })
        for (const pkg of ['pdfjs-dist', 'mammoth']) {
          const srcPkg = path.join(projectRoot, 'node_modules', pkg)
          const destPkg = path.join(outputNodeModules, pkg)
          if (fs.existsSync(srcPkg)) {
            if (fs.existsSync(destPkg)) {
              fs.rmSync(destPkg, { recursive: true, force: true })
            }
            fs.cpSync(srcPkg, destPkg, { recursive: true })
            console.log(`✅ Nitro: 已复制 ${pkg} 到 ${destPkg}`)
          } else {
            console.warn(`⚠️ [Nitro Hook] ${pkg} 源目录不存在: ${srcPkg}`)
          }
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
    uploadDir: './uploads',
    rag: {
      provider: 'tokenrhythm',
      endpoint: 'https://tokenrhythm.studio/v1',
      model: 'deepseek-v4-flash',
      // apiKey 通过环境变量 NUXT_RAG_APIKEY 在运行时注入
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
