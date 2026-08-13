/**
 * RAG 流式问答接口（SSE 流式）
 * 接口路径: POST /api/rag/query-stream
 * 请求体: { question: string, chatHistory?: any[] }
 *
 * 与 /api/rag/query 功能相同，但通过 SSE 流式逐 token 返回回答，实现打字机效果。
 *
 * SSE 事件类型：
 * - event: token    — 文本片段 { content }
 * - event: sources  — 引用来源 { sources: [...] }
 * - event: usage    — token 用量 { usage: {...} }
 * - event: error    — 错误 { message }
 * - event: done     — 完成
 */
import { defineEventHandler, readBody, createError, sendStream, setResponseHeaders } from 'h3'
import path from 'node:path'
import { RAGEngine } from '../../utils/ragEngine'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig()
  const envUploadDir = process.env.NUXT_UPLOADDIR || process.env.NUXT_UPLOAD_DIR || process.env.UPLOAD_DIR
  const rawDir = envUploadDir || config.uploadDir
  const uploadDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(rawDir)
  const body = await readBody(event)

  // 校验 question 参数
  if (!body.question || typeof body.question !== 'string' || body.question.trim() === '') {
    throw createError({
      statusCode: 400,
      statusMessage: '请提供有效的问题'
    })
  }

  // LLM 配置
  const llmProvider = config.rag?.provider || process.env.RAG_PROVIDER
  const llmEndpoint = config.rag?.endpoint || process.env.RAG_ENDPOINT
  const llmModel = config.rag?.model || process.env.RAG_MODEL
  const llmApiKey = config.rag?.apiKey || process.env.NUXT_RAG_APIKEY || process.env.RAG_API_KEY

  const engine = new RAGEngine({
    uploadDir,
    llmProvider,
    llmEndpoint,
    llmModel,
    llmApiKey
  })

  // 设置 SSE 响应头
  setResponseHeaders(event, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive'
  })

  // 用 ReadableStream 把 RAG 流式事件转换为 SSE
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()
      const send = (eventType: string, data: any) => {
        controller.enqueue(encoder.encode(`event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`))
      }

      try {
        for await (const ev of engine.queryStream(body.question.trim(), body.chatHistory || [])) {
          send(ev.type, ev)
        }
      } catch (err: any) {
        console.error('RAG SSE stream failed:', err)
        send('error', { message: '服务暂时不可用，请稍后重试' })
      } finally {
        controller.close()
      }
    }
  })

  return sendStream(event, stream)
})
