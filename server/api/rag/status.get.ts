/**
 * RAG 状态查询接口
 * 接口路径: GET /api/rag/status
 * 功能说明:
 *   - 查询当前 RAG 索引的整体统计信息（如文档数、分块数等）
 *   - 列出所有已建立索引的文档
 *   - 返回当前 LLM 配置概要（provider / model / 是否已配置）
 */
import { defineEventHandler } from 'h3'
import path from 'node:path'
import { RAGEngine } from '../../utils/ragEngine'

export default defineEventHandler(async () => {
  // 读取运行时配置；优先用环境变量兜底（Nuxt runtimeConfig 序列化可能不完整）
  const config = useRuntimeConfig()
  const envUploadDir = process.env.NUXT_UPLOADDIR || process.env.NUXT_UPLOAD_DIR || process.env.UPLOAD_DIR
  const rawDir = envUploadDir || config.uploadDir
  const uploadDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(rawDir)

  // 实例化 RAG 引擎（用于查询状态）
  const engine = new RAGEngine({
    uploadDir
  })

  // 获取已索引文档列表与整体统计信息
  const indexedDocs = await engine.getIndexedDocs()
  const stats = await engine.getStats()

  // LLM 配置概要：兼容 .env 的 RAG_* 命名与 NUXT_RAG_APIKEY（provider 为 'mock' 或未设置时视为未真正配置）
  const llmProvider = config.rag?.provider || process.env.RAG_PROVIDER || 'mock'
  const llmModel = config.rag?.model || process.env.RAG_MODEL || 'N/A'
  const llmApiKey = config.rag?.apiKey || process.env.NUXT_RAG_APIKEY || process.env.RAG_API_KEY
  return {
    success: true,
    stats,
    indexedDocs,
    llmConfig: {
      provider: llmProvider,
      model: llmModel,
      configured: !!llmProvider && llmProvider !== 'mock' && !!llmApiKey
    }
  }
})
