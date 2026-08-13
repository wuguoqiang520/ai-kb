/**
 * Agent 对话接口（流式 SSE）
 * 接口路径: POST /api/agent/chat
 * 请求体: { question: string, chatHistory?: any[] }
 *
 * 将项目从单轮 RAG 问答升级为 Agent 对话：
 * LLM 自主决策调用工具（知识库检索/计算/时间等），多轮循环后流式输出回答。
 *
 * SSE 事件类型（每条事件格式: `event: <type>\ndata: <json>\n\n`）：
 * - start:       会话开始
 * - tool_start:  工具开始调用 { name, args }
 * - tool_end:    工具调用完成 { name, result }
 * - token:       最终回答的文本片段 { content }
 * - done:        会话结束 { usage }
 * - error:       错误 { message }
 */
import { defineEventHandler, readBody, createError, sendStream, setResponseHeaders } from 'h3'
import path from 'node:path'
import { AgentEngine } from '../../utils/agentEngine'

export default defineEventHandler(async (event) => {
  // 读取运行时配置；优先用环境变量兜底（Nuxt runtimeConfig 序列化可能不完整）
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

  // LLM 配置：优先 runtimeConfig，其次环境变量兜底（兼容 .env 的 RAG_* 命名与 NUXT_RAG_APIKEY）
  const llmProvider = config.rag?.provider || process.env.RAG_PROVIDER
  const llmEndpoint = config.rag?.endpoint || process.env.RAG_ENDPOINT
  const llmModel = config.rag?.model || process.env.RAG_MODEL
  const llmApiKey = config.rag?.apiKey || process.env.NUXT_RAG_APIKEY || process.env.RAG_API_KEY

  // 实例化 Agent 引擎
  const engine = new AgentEngine({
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

  // 用 ReadableStream 把 Agent 的事件流转换为 SSE
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()
      const send = (eventType: string, data: any) => {
        controller.enqueue(encoder.encode(`event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`))
      }

      try {
        for await (const ev of engine.runStream(body.question.trim(), body.chatHistory || [])) {
          send(ev.type, ev)
        }
      } catch (err: any) {
        console.error('Agent SSE stream failed:', err)
        send('error', { type: 'error', message: '服务暂时不可用，请稍后重试' })
      } finally {
        controller.close()
      }
    }
  })

  return sendStream(event, stream)
})
