/**
 * RAG 问答接口
 * 接口路径: POST /api/rag/query
 * 请求体: { question: string, chatHistory?: any[] }
 * 功能说明:
 *   - 接收用户问题（及可选的上下文历史）
 *   - 实例化 RAGEngine，执行 TF-IDF 向量检索召回相关文档片段
 *   - 将召回内容作为上下文交由 LLM 生成回答
 *   - 返回答案、引用来源及 token 使用情况
 */
import { defineEventHandler, readBody, createError } from 'h3'
import path from 'node:path'
import { RAGEngine } from '../../utils/ragEngine'

export default defineEventHandler(async (event) => {
  // 读取运行时配置；优先用环境变量兜底（Nuxt runtimeConfig 序列化可能不完整）
  const config = useRuntimeConfig()
  const envUploadDir = process.env.NUXT_UPLOADDIR || process.env.NUXT_UPLOAD_DIR || process.env.UPLOAD_DIR
  const rawDir = envUploadDir || config.uploadDir
  const uploadDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(rawDir)
  // 解析请求体
  const body = await readBody(event)

  // 校验 question 参数：必须为非空字符串
  if (!body.question || typeof body.question !== 'string' || body.question.trim() === '') {
    throw createError({
      statusCode: 400,
      statusMessage: '请提供有效的问题'
    })
  }

  // 实例化 RAG 引擎，传入上传目录与 LLM 相关配置
  const engine = new RAGEngine({
    uploadDir,
    llmProvider: config.rag?.provider,
    llmEndpoint: config.rag?.endpoint,
    llmModel: config.rag?.model,
    llmApiKey: config.rag?.apiKey
  })

  // 执行检索 + 生成（传入去除首尾空白的问题与可选的聊天历史）
  const result = await engine.query(
    body.question.trim(),
    body.chatHistory || []
  )

  return {
    success: true,
    answer: result.answer,
    sources: result.sources,
    usage: result.usage
  }
})
