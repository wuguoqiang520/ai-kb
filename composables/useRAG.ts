import { ref, reactive, computed } from 'vue'

// 聊天消息结构
export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  // RAG 检索到的参考来源文档列表
  sources?: Array<{
    docId: string
    fileName: string
    content: string
    score: number
  }>
  // LLM token 使用量统计
  usage?: {
    promptTokens: number
    completionTokens: number
    totalTokens: number
  }
  // Agent 模式：工具调用过程记录
  toolCalls?: Array<{
    name: string
    args: any
    result: string
    status: 'running' | 'done'
  }>
  timestamp: string
}

// RAG 系统状态信息
export interface RAGStatus {
  success: boolean
  // 索引统计：文档总数与文本块总数
  stats: { totalDocs: number; totalChunks: number }
  // 已索引文档列表
  indexedDocs: Array<{
    docId: string
    fileName: string
    indexedAt: string
    chunksCount: number
  }>
  // LLM 配置信息（提供商、模型名、是否已配置）
  llmConfig: {
    provider: string
    model: string
    configured: boolean
  }
}

// 聊天消息列表（模块级共享状态）
const messages = ref<ChatMessage[]>([])
// 问答请求加载状态
const loading = ref(false)
// AI 回复期间用户继续发送的问题队列
const pendingQueue = ref<string[]>([])
// 队列处理中标识，避免并发重复启动消费
let processingQueue = false
// 当前待处理问题数量
const queuedCount = computed(() => pendingQueue.value.length)
// RAG 系统状态
const status = ref<RAGStatus | null>(null)
// 状态加载中标识
const statusLoading = ref(false)
// 用户可见的兜底文案：真实错误只记录到控制台，不直接展示在对话里
const FALLBACK_ERROR_MESSAGE = '抱歉，服务暂时开小差了，请稍后再试。'

export function useRAG() {
  // 获取 RAG 系统状态：索引统计、已索引文档、LLM 配置
  async function fetchStatus() {
    statusLoading.value = true
    try {
      status.value = await $fetch<RAGStatus>('/api/rag/status')
    } catch (e: any) {
      console.error('Failed to fetch RAG status:', e)
    } finally {
      statusLoading.value = false
    }
  }

  // 向知识库提问（非流式）：将用户问题加入消息历史，请求 /api/rag/query
  async function askQuestion(question: string): Promise<boolean> {
    if (!question.trim()) return false

    loading.value = true
    messages.value.push({
      role: 'user',
      content: question,
      timestamp: new Date().toISOString()
    })

    try {
      const chatHistory = messages.value.slice(-10).map(m => ({
        role: m.role,
        content: m.content
      }))

      const response = await $fetch<{
        success: boolean
        answer: string
        sources: any[]
        usage: any
      }>('/api/rag/query', {
        method: 'POST',
        body: {
          question,
          chatHistory: chatHistory.slice(0, -1)
        }
      })

      messages.value.push({
        role: 'assistant',
        content: response.answer,
        sources: response.sources,
        usage: response.usage,
        timestamp: new Date().toISOString()
      })

      return true
    } catch (e: any) {
      console.error('RAG query failed:', e)
      messages.value.push({
        role: 'assistant',
        content: FALLBACK_ERROR_MESSAGE,
        timestamp: new Date().toISOString()
      })
      return false
    } finally {
      loading.value = false
    }
  }

  // 向知识库提问（流式版）：通过 SSE 逐 token 接收回答，实现打字机效果
  async function askQuestionStream(question: string): Promise<boolean> {
    if (!question.trim()) return false
    loading.value = true

    // 加入用户消息
    messages.value.push({
      role: 'user',
      content: question,
      timestamp: new Date().toISOString()
    })

    // 预创建 assistant 消息，流式过程中原地更新 content
    // 必须用 reactive 包裹：直接改普通对象不会触发 Vue 视图更新
    const assistantMsg = reactive<ChatMessage>({
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString()
    })
    messages.value.push(assistantMsg)

    try {
      const chatHistory = messages.value
        .slice(0, -2)
        .slice(-10)
        .map(m => ({ role: m.role, content: m.content }))

      const response = await fetch('/api/rag/query-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, chatHistory })
      })

      if (!response.ok || !response.body) {
        throw new Error(`请求失败: ${response.status}`)
      }

      // 读取 SSE 流
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split('\n\n')
        buffer = parts.pop() || ''
        for (const part of parts) {
          const lines = part.split('\n')
          let eventType = ''
          let dataStr = ''
          for (const line of lines) {
            if (line.startsWith('event:')) eventType = line.slice(6).trim()
            else if (line.startsWith('data:')) dataStr = line.slice(5).trim()
          }
          if (!dataStr) continue
          try {
            const data = JSON.parse(dataStr)
            switch (eventType) {
              case 'token':
                assistantMsg.content += data.content
                break
              case 'sources':
                assistantMsg.sources = data.sources
                break
              case 'usage':
                assistantMsg.usage = normalizeUsage(data.usage)
                break
              case 'error':
                console.error('RAG stream error:', data.message || data)
                assistantMsg.content += `\n\n${FALLBACK_ERROR_MESSAGE}`
                break
            }
          } catch {}
        }
      }
      return true
    } catch (e: any) {
      console.error('RAG stream request failed:', e)
      assistantMsg.content = FALLBACK_ERROR_MESSAGE
      return false
    } finally {
      loading.value = false
    }
  }

  // Agent 模式提问：流式调用 /api/agent/chat，实时展示工具调用过程与逐字回答
  async function askAgent(question: string): Promise<boolean> {
    if (!question.trim()) return false
    loading.value = true

    // 加入用户消息
    messages.value.push({
      role: 'user',
      content: question,
      timestamp: new Date().toISOString()
    })

    // 预创建 assistant 消息，流式过程中原地更新（toolCalls + content）
    // 必须用 reactive 包裹：直接改普通对象不会触发 Vue 视图更新
    const assistantMsg = reactive<ChatMessage>({
      role: 'assistant',
      content: '',
      toolCalls: [],
      timestamp: new Date().toISOString()
    })
    messages.value.push(assistantMsg)

    try {
      // 取最近 10 条历史（排除刚加入的用户消息与空 assistant）
      const chatHistory = messages.value
        .slice(0, -2)
        .slice(-10)
        .map(m => ({ role: m.role, content: m.content }))

      const response = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, chatHistory })
      })

      if (!response.ok || !response.body) {
        throw new Error(`请求失败: ${response.status}`)
      }

      // 读取 SSE 流
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        // SSE 事件以空行分隔
        const parts = buffer.split('\n\n')
        buffer = parts.pop() || ''
        for (const part of parts) {
          const lines = part.split('\n')
          let eventType = ''
          let dataStr = ''
          for (const line of lines) {
            if (line.startsWith('event:')) eventType = line.slice(6).trim()
            else if (line.startsWith('data:')) dataStr = line.slice(5).trim()
          }
          if (!dataStr) continue
          try {
            const data = JSON.parse(dataStr)
            handleAgentEvent(eventType, data, assistantMsg)
          } catch {}
        }
      }
      return true
    } catch (e: any) {
      console.error('Agent request failed:', e)
      assistantMsg.content = FALLBACK_ERROR_MESSAGE
      return false
    } finally {
      loading.value = false
    }
  }

  // 处理 Agent SSE 事件，原地更新 assistantMsg（工具调用过程 + 流式回答）
  // 发送 Agent 问题：AI 回复中时先进入队列，回复结束后自动依次处理
  async function sendAgentQuestion(question: string): Promise<boolean> {
    if (!question.trim()) return false

    pendingQueue.value.push(question)
    if (processingQueue) return true

    processingQueue = true
    try {
      while (pendingQueue.value.length > 0) {
        const next = pendingQueue.value.shift()
        if (next) await askAgent(next)
      }
    } finally {
      processingQueue = false
    }
    return true
  }

  // 处理 Agent SSE 事件，原地更新 assistantMsg（工具调用过程 + 流式回答）
  function handleAgentEvent(type: string, data: any, msg: ChatMessage) {
    if (!msg.toolCalls) msg.toolCalls = []
    switch (type) {
      case 'tool_start':
        msg.toolCalls.push({ name: data.name, args: data.args, result: '', status: 'running' })
        break
      case 'tool_end': {
        // 找到最后一个 running 的同名工具，填入结果
        const running = [...msg.toolCalls].reverse().find(
          t => t.name === data.name && t.status === 'running'
        )
        if (running) {
          running.result = data.result
          running.status = 'done'
        }
        break
      }
      case 'token':
        msg.content += data.content
        break
      case 'done':
        msg.usage = normalizeUsage(data.usage)
        break
      case 'error':
        console.error('Agent stream error:', data.message || data)
        msg.content = msg.content ? `${msg.content}\n\n${FALLBACK_ERROR_MESSAGE}` : FALLBACK_ERROR_MESSAGE
        break
    }
  }

  // 统一 LLM usage 字段：OpenAI/TokenRhythm 返回 snake_case，界面使用 camelCase
  function normalizeUsage(usage: any): ChatMessage['usage'] {
    if (!usage || typeof usage !== 'object') return undefined
    return {
      promptTokens: usage.promptTokens ?? usage.prompt_tokens ?? 0,
      completionTokens: usage.completionTokens ?? usage.completion_tokens ?? 0,
      totalTokens: usage.totalTokens ?? usage.total_tokens ?? 0
    }
  }

  // 为指定文件建立索引：调用 POST /api/rag（对应 server/api/rag/index.post.ts）
  // Nuxt3 路由约定：[dir]/index.post.ts → POST /api/[dir]（注意不带 /index 后缀）
  async function indexFiles(fileIds: string[]): Promise<boolean> {
    try {
      const response = await $fetch<{ success: boolean }>('/api/rag', {
        method: 'POST',
        body: { fileIds }
      })
      if (response.success) {
        await fetchStatus()
        return true
      }
      return false
    } catch (e: any) {
      console.error('Failed to index files:', e)
      return false
    }
  }

  // 移除指定文档的索引：调用 DELETE /api/rag/docs/:docId，成功后刷新状态
  async function removeDocIndex(docId: string): Promise<boolean> {
    try {
      const response = await $fetch<{ success: boolean }>(`/api/rag/docs/${docId}`, {
        method: 'DELETE'
      })
      if (response.success) {
        await fetchStatus()
        return true
      }
      return false
    } catch (e: any) {
      console.error('Failed to remove doc index:', e)
      return false
    }
  }

  // 清空当前聊天消息历史
  function clearMessages() {
    messages.value = []
    pendingQueue.value = []
  }

  // 获取聊天历史的简化形式（仅包含 role 与 content）
  function getChatHistory() {
    return messages.value.map(m => ({
      role: m.role,
      content: m.content
    }))
  }

  return {
    messages,
    loading,
    status,
    statusLoading,
    askQuestion,
    askQuestionStream,
    askAgent,
    sendAgentQuestion,
    queuedCount,
    fetchStatus,
    indexFiles,
    removeDocIndex,
    clearMessages,
    getChatHistory
  }
}
