/**
 * RAG 索引构建接口
 * 接口路径: POST /api/rag/index
 * 请求体: { fileIds: string[] }
 * 功能说明:
 *   - 接收待索引的文件 ID 列表
 *   - 从 SQLite 数据库读取文件记录
 *   - 实例化 RAGEngine 并对每个文件执行文本提取与向量化
 *   - 返回每个文件的索引结果及成功/失败统计
 */
import { defineEventHandler, readBody, createError } from 'h3'
import path from 'node:path'
import { RAGEngine } from '../../utils/ragEngine'
import { getFileById } from '../../utils/database'

export default defineEventHandler(async (event) => {
  // 读取运行时配置；优先用环境变量兜底（Nuxt runtimeConfig 序列化可能不完整）
  const config = useRuntimeConfig()
  const envUploadDir = process.env.NUXT_UPLOADDIR || process.env.NUXT_UPLOAD_DIR || process.env.UPLOAD_DIR
  const rawDir = envUploadDir || config.uploadDir
  const uploadDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(rawDir)
  // 解析请求体
  const body = await readBody(event)

  // 校验 fileIds 参数：必须为非空数组
  if (!body.fileIds || !Array.isArray(body.fileIds) || body.fileIds.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: '请提供要索引的文件 ID 列表'
    })
  }

  // LLM 配置：优先 runtimeConfig，其次环境变量兜底（兼容 .env 的 RAG_* 命名与 NUXT_RAG_APIKEY）
  const llmProvider = config.rag?.provider || process.env.RAG_PROVIDER
  const llmEndpoint = config.rag?.endpoint || process.env.RAG_ENDPOINT
  const llmModel = config.rag?.model || process.env.RAG_MODEL
  const llmApiKey = config.rag?.apiKey || process.env.NUXT_RAG_APIKEY || process.env.RAG_API_KEY

  // 实例化 RAG 引擎，传入上传目录与 LLM 相关配置
  const engine = new RAGEngine({
    uploadDir,
    llmProvider,
    llmEndpoint,
    llmModel,
    llmApiKey
  })

  // 收集每个文件的索引结果
  const results = []

  // 遍历文件 ID 列表，逐个执行索引
  for (const fileId of body.fileIds) {
    // 从 SQLite 数据库查找文件记录（record.path 已经过绝对路径归一化）
    const record = getFileById(uploadDir, fileId)
    if (!record) {
      // 文件记录不存在，记录失败结果并跳过
      results.push({ fileId, success: false, message: '文件不存在' })
      continue
    }

    // 调用引擎执行文本提取 + 向量化索引
    const result = await engine.indexFile(fileId, record.originalName)
    results.push(result)
  }

  // 统计成功数量
  const successCount = results.filter(r => r.success).length

  return {
    success: true,
    total: results.length,
    successCount,
    failedCount: results.length - successCount,
    results
  }
})
