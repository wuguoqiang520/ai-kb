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

  return {
    success: true,
    stats,
    indexedDocs,
    // LLM 配置概要：provider 为 'mock' 或未设置时视为未真正配置
    llmConfig: {
      provider: config.rag?.provider || 'mock',
      model: config.rag?.model || 'N/A',
      configured: config.rag?.provider && config.rag?.provider !== 'mock'
    }
  }
})
