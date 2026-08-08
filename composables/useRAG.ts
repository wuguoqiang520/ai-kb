import { ref } from 'vue'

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
// RAG 系统状态
const status = ref<RAGStatus | null>(null)
// 状态加载中标识
const statusLoading = ref(false)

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

  // 向知识库提问：将用户问题加入消息历史，携带最近 10 条上下文请求 /api/rag/query
  async function askQuestion(question: string): Promise<boolean> {
    if (!question.trim()) return false

    loading.value = true
    messages.value.push({
      role: 'user',
      content: question,
      timestamp: new Date().toISOString()
    })

    try {
      // 取最近 10 条消息作为上下文历史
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
          // 排除最后一条刚加入的用户消息，避免重复
          chatHistory: chatHistory.slice(0, -1)
        }
      })

      // 将 AI 回答及来源、token 用量推入消息列表
      messages.value.push({
        role: 'assistant',
        content: response.answer,
        sources: response.sources,
        usage: response.usage,
        timestamp: new Date().toISOString()
      })

      return true
    } catch (e: any) {
      // 请求异常时将错误信息以助手消息形式展示
      messages.value.push({
        role: 'assistant',
        content: `抱歉，发生了错误：${e.statusMessage || e.message}`,
        timestamp: new Date().toISOString()
      })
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
    const assistantMsg: ChatMessage = {
      role: 'assistant',
      content: '',
      toolCalls: [],
      timestamp: new Date().toISOString()
    }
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
      assistantMsg.content = `抱歉，发生错误：${e.message || e.statusMessage}`
      return false
    } finally {
      loading.value = false
    }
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
        msg.usage = data.usage
        break
      case 'error':
        msg.content += `\n错误: ${data.message}`
        break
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
    askAgent,
    fetchStatus,
    indexFiles,
    removeDocIndex,
    clearMessages,
    getChatHistory
  }
}
