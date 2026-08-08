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
  // 读取运行时配置；统一把 uploadDir 解析为绝对路径
  const config = useRuntimeConfig()
  const uploadDir = path.isAbsolute(config.uploadDir) ? config.uploadDir : path.resolve(config.uploadDir)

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
