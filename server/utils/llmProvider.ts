/**
 * LLM 提供商封装模块
 *
 * 统一封装对多种大语言模型（LLM）服务的调用，支持四种提供商模式：
 * - ollama：本地 Ollama 服务
 * - openai：OpenAI 兼容接口
 * - tokenrhythm：TokenRhythm 服务（OpenAI 兼容）
 * - mock：模拟模式，用于无真实 LLM 时的演示与调试
 *
 * 对外提供统一的两类接口：
 * - chat()：非流式一次性返回完整回答
 * - streamChat()：流式逐 token 产出回答（AsyncGenerator）
 *
 * 在项目角色：作为 RAG 引擎的生成层，由 ragEngine.query 调用，
 * 基于检索到的上下文生成最终回答。
 */

/**
 * LLM 配置接口
 */
export interface LLMConfig {
  provider: 'ollama' | 'openai' | 'tokenrhythm' | 'mock' // 提供商类型
  endpoint?: string    // 服务地址
  model?: string       // 模型名称
  apiKey?: string      // API 密钥（OpenAI/TokenRhythm 需要）
}

/**
 * 聊天消息接口
 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' // 消息角色
  content: string                       // 消息内容
}

/**
 * Function Calling 工具调用结构（OpenAI 兼容）
 */
export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string } // arguments 为 JSON 字符串
}

/**
 * Agent 消息接口（扩展自 ChatMessage，支持 tool 角色与 tool_calls）
 * - assistant 消息可携带 tool_calls 表示 LLM 决定调用工具
 * - tool 消息携带 tool_call_id 与工具执行结果
 */
export interface AgentMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: ToolCall[]
  tool_call_id?: string
}

/**
 * 工具调用响应接口
 * LLM 要么返回 tool_calls（需要执行工具），要么返回 content（最终回答）
 */
export interface LLMToolResponse {
  content: string | null   // 最终回答（无工具调用时）
  toolCalls?: ToolCall[]   // LLM 决定调用的工具列表
  usage?: {
    promptTokens: number
    completionTokens: number
    totalTokens: number
  }
}

/**
 * LLM 响应接口
 */
export interface LLMResponse {
  content: string  // 生成的回答文本
  usage?: {        // token 用量统计（可选）
    promptTokens: number     // 输入 token 数
    completionTokens: number // 输出 token 数
    totalTokens: number      // 总 token 数
  }
}

/**
 * LLM 提供商类
 * 统一封装各提供商的 chat 与流式 chat 调用
 */
// Transient upstream failures that usually succeed on retry.
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504])

async function fetchWithRetry(url: string, init: RequestInit, maxAttempts = 3): Promise<Response> {
  let response: Response | null = null
  let lastError: unknown

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      response = await fetch(url, init)
      if (response.ok || !RETRYABLE_STATUS.has(response.status)) return response
    } catch (err) {
      lastError = err
      response = null
    }
    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 500))
    }
  }

  if (response) return response
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

export class LLMProvider {
  private config: LLMConfig

  /**
   * 构造函数
   * 合并默认配置：未指定 provider 时使用 mock；tokenrhythm 提供默认 endpoint 与模型
   * @param config 部分配置，缺省项会以默认值填充
   */
  constructor(config?: Partial<LLMConfig>) {
    const provider = (config?.provider as LLMConfig['provider']) || 'mock'
    let endpoint = config?.endpoint || ''
    // tokenrhythm 未指定 endpoint 时使用官方默认地址
    if (provider === 'tokenrhythm' && !endpoint) {
      endpoint = 'https://tokenrhythm.studio/v1'
    }
    this.config = {
      provider,
      endpoint,
      // 不同提供商的默认模型
      model: config?.model || (provider === 'tokenrhythm' ? 'deepseek-v4-flash' : 'llama2'),
      apiKey: config?.apiKey || ''
    }
  }

  /**
   * 非流式聊天接口
   * 根据当前 provider 分发到对应实现
   * @param messages 消息列表
   * @returns 完整的 LLM 响应
   */
  async chat(messages: ChatMessage[]): Promise<LLMResponse> {
    switch (this.config.provider) {
      case 'ollama':
        return this.chatOllama(messages)
      case 'openai':
        return this.chatOpenAI(messages)
      case 'tokenrhythm':
        return this.chatTokenRhythm(messages)
      default:
        return this.chatMock(messages)
    }
  }

  /**
   * 工具调用聊天接口（Function Calling）
   * LLM 可自主决定调用工具，返回 tool_calls 或直接回答。
   * - openai / tokenrhythm：走标准 OpenAI 兼容 tools 参数
   * - ollama：当前版本 tools 支持不稳定，回退到 mock 路由
   * - mock：用关键词模拟"LLM 决定调用哪个工具"，便于无 API key 演示
   * @param messages 消息列表（含 tool 角色消息）
   * @param tools 工具 schema 列表
   */
  async chatWithTools(
    messages: AgentMessage[],
    tools?: any[]
  ): Promise<LLMToolResponse> {
    // mock / ollama / 无工具 → 走模拟路由
    if (this.config.provider === 'mock' || this.config.provider === 'ollama' || !tools || tools.length === 0) {
      return this.chatWithToolsMock(messages)
    }

    // OpenAI / TokenRhythm 兼容接口
    const endpoint = this.config.provider === 'tokenrhythm'
      ? `${this.config.endpoint}/chat/completions`
      : `${this.config.endpoint}/v1/chat/completions`

    const response = await fetchWithRetry(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.config.apiKey}`
      },
      body: JSON.stringify({
        model: this.config.model,
        messages,
        tools,
        tool_choice: 'auto',
        stream: false
      })
    })

    if (!response.ok) {
      let detail = ''
      try {
        detail = (await response.text()).slice(0, 200)
      } catch {}
      throw new Error(`LLM API error: ${response.status} ${response.statusText}${detail ? `: ${detail}` : ''}`)
    }

    const data = await response.json()
    const msg = data.choices[0]?.message
    return {
      content: msg?.content || null,
      toolCalls: msg?.tool_calls,
      usage: data.usage
    }
  }

  /**
   * Mock 工具调用路由
   * 无真实 LLM 时用关键词模拟"LLM 决定调用哪个工具"，让 Agent 流程可演示。
   * 流程：首轮按关键词选工具 → 工具执行后产生 tool 消息 → 次轮汇总生成回答
   */
  private async chatWithToolsMock(messages: AgentMessage[]): Promise<LLMToolResponse> {
    const lastUser = [...messages].reverse().find(m => m.role === 'user')?.content || ''
    const hasToolResult = messages.some(m => m.role === 'tool')
    const mockUsage = { promptTokens: 50, completionTokens: 30, totalTokens: 80 }

    // 已有工具结果 → 汇总生成最终回答
    if (hasToolResult) {
      const toolResults = messages.filter(m => m.role === 'tool').map(m => m.content).join('\n\n')
      return {
        content: `根据工具调用结果：\n\n${toolResults}\n\n以上是处理结果。${this.config.provider === 'mock' ? '\n\n（当前为模拟模式，配置真实 LLM 可获得更智能的回答）' : ''}`,
        usage: mockUsage
      }
    }

    // 关键词路由：决定调用哪个工具
    if (/几点|时间|日期|今天|现在|星期|几号/.test(lastUser)) {
      return {
        content: null,
        toolCalls: [{ id: 'mock_call_1', type: 'function', function: { name: 'get_current_datetime', arguments: '{}' } }],
        usage: mockUsage
      }
    }
    const calcMatch = lastUser.match(/[\d+\-*/().\s]{3,}/)
    if (/计算|等于|多少|算/.test(lastUser) || (calcMatch && /[+\-*/]/.test(calcMatch[0]))) {
      return {
        content: null,
        toolCalls: [{ id: 'mock_call_1', type: 'function', function: { name: 'calculate', arguments: JSON.stringify({ expression: calcMatch ? calcMatch[0].trim() : '1+1' }) } }],
        usage: mockUsage
      }
    }
    if (/有哪些文档|文档列表|列表|都有什么/.test(lastUser)) {
      return {
        content: null,
        toolCalls: [{ id: 'mock_call_1', type: 'function', function: { name: 'list_documents', arguments: '{}' } }],
        usage: mockUsage
      }
    }
    // 默认检索知识库
    return {
      content: null,
      toolCalls: [{ id: 'mock_call_1', type: 'function', function: { name: 'search_knowledge_base', arguments: JSON.stringify({ query: lastUser }) } }],
      usage: mockUsage
    }
  }

  /**
   * 流式聊天接口
   * 逐 token 产出回答内容
   * @param messages 消息列表
   * @returns 异步生成器，每次 yield 一段文本
   */
  async *streamChat(messages: ChatMessage[]): AsyncGenerator<string> {
    switch (this.config.provider) {
      case 'ollama':
        yield* this.streamOllama(messages)
        break
      case 'openai':
        yield* this.streamOpenAI(messages)
        break
      case 'tokenrhythm':
        yield* this.streamTokenRhythm(messages)
        break
      default:
        yield* this.streamMock(messages)
    }
  }

  /**
   * Ollama 非流式聊天
   * 调用 Ollama 的 /api/chat 接口
   */
  private async chatOllama(messages: ChatMessage[]): Promise<LLMResponse> {
    // 分离 system 消息与其它消息
    const systemPrompt = messages.find(m => m.role === 'system')?.content || ''
    const userMessages = messages.filter(m => m.role !== 'system')

    const response = await fetchWithRetry(`${this.config.endpoint}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.config.model,
        // 拼装消息：system 在前（若存在），其余在后
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          ...userMessages
        ],
        stream: false
      })
    })

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status}`)
    }

    const data = await response.json()
    return {
      // 兼容 data.message.content 与 data.response 两种返回结构
      content: data.message?.content || data.response || '',
      usage: {
        promptTokens: 0,      // Ollama 不返回详细 token 用量，置 0
        completionTokens: 0,
        totalTokens: 0
      }
    }
  }

  /**
   * Ollama 流式聊天
   * 通过 SSE 逐行读取 /api/chat 的流式响应
   */
  private async *streamOllama(messages: ChatMessage[]): AsyncGenerator<string> {
    const systemPrompt = messages.find(m => m.role === 'system')?.content || ''
    const userMessages = messages.filter(m => m.role !== 'system')

    const response = await fetchWithRetry(`${this.config.endpoint}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.config.model,
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          ...userMessages
        ],
        stream: true
      })
    })

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status}`)
    }

    const body = response.body
    if (!body) return

    const reader = body.getReader()
    const decoder = new TextDecoder()
    let buffer = '' // 缓冲区，处理半行数据

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      // 累积到缓冲区并按行切分，最后一行不完整则保留在 buffer 中
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (line.trim().startsWith('data:')) {
          try {
            const jsonStr = line.slice(5).trim() // 去掉 "data:" 前缀
            if (jsonStr) {
              const data = JSON.parse(jsonStr)
              if (data.message?.content) {
                yield data.message.content // 逐段产出内容
              }
            }
          } catch {} // 跳过无法解析的行
        }
      }
    }
  }

  /**
   * OpenAI 非流式聊天
   * 调用 OpenAI 兼容的 /v1/chat/completions 接口
   */
  private async chatOpenAI(messages: ChatMessage[]): Promise<LLMResponse> {
    const response = await fetchWithRetry(`${this.config.endpoint}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.config.apiKey}` // 携带 API Key
      },
      body: JSON.stringify({
        model: this.config.model,
        messages,
        stream: false
      })
    })

    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.status}`)
    }

    const data = await response.json()
    return {
      content: data.choices[0]?.message?.content || '', // 取首个候选回答
      usage: data.usage // 直接透传 usage 字段
    }
  }

  /**
   * OpenAI 流式聊天
   * 读取 /v1/chat/completions 的 SSE 流，遇到 [DONE] 结束
   */
  private async *streamOpenAI(messages: ChatMessage[]): AsyncGenerator<string> {
    const response = await fetchWithRetry(`${this.config.endpoint}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.config.apiKey}`
      },
      body: JSON.stringify({
        model: this.config.model,
        messages,
        stream: true
      })
    })

    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.status}`)
    }

    const body = response.body
    if (!body) return

    const reader = body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (line.trim().startsWith('data:')) {
          const dataStr = line.slice(5).trim()
          if (dataStr === '[DONE]') return // 流结束标志
          try {
            const data = JSON.parse(dataStr)
            if (data.choices[0]?.delta?.content) {
              yield data.choices[0].delta.content // 逐段产出增量内容
            }
          } catch {}
        }
      }
    }
  }

  /**
   * TokenRhythm 非流式聊天
   * 接口与 OpenAI 兼容，但路径为 /chat/completions（无 /v1 前缀）
   */
  private async chatTokenRhythm(messages: ChatMessage[]): Promise<LLMResponse> {
    const response = await fetchWithRetry(`${this.config.endpoint}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.config.apiKey}`
      },
      body: JSON.stringify({
        model: this.config.model,
        messages,
        stream: false
      })
    })

    if (!response.ok) {
      throw new Error(`TokenRhythm API error: ${response.status} ${response.statusText}`)
    }

    const data = await response.json()
    return {
      content: data.choices[0]?.message?.content || '',
      usage: data.usage
    }
  }

  /**
   * TokenRhythm 流式聊天
   * SSE 流式读取，逻辑与 OpenAI 流式一致
   */
  private async *streamTokenRhythm(messages: ChatMessage[]): AsyncGenerator<string> {
    const response = await fetchWithRetry(`${this.config.endpoint}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.config.apiKey}`
      },
      body: JSON.stringify({
        model: this.config.model,
        messages,
        stream: true
      })
    })

    if (!response.ok) {
      throw new Error(`TokenRhythm API error: ${response.status} ${response.statusText}`)
    }

    const body = response.body
    if (!body) return

    const reader = body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (line.trim().startsWith('data:')) {
          const dataStr = line.slice(5).trim()
          if (dataStr === '[DONE]') return
          try {
            const data = JSON.parse(dataStr)
            if (data.choices[0]?.delta?.content) {
              yield data.choices[0].delta.content
            }
          } catch {}
        }
      }
    }
  }

  /**
   * Mock 非流式聊天
   * 用于无真实 LLM 时的演示。当 system prompt 包含「检索到的相关文档」时，
   * 会拼装检索内容生成参考回答，否则返回配置提示。
   */
  private async chatMock(messages: ChatMessage[]): Promise<LLMResponse> {
    const userMessage = messages.filter(m => m.role === 'user').pop()?.content || ''
    const systemMessage = messages.find(m => m.role === 'system')?.content || ''

    // 识别 RAG 场景（system prompt 含检索文档）
    if (systemMessage && systemMessage.includes('检索到的相关文档')) {
      const docMatch = systemMessage.match(/检索到的相关文档[:\s]*([\s\S]*?)(?:请|$)/)
      const docs = docMatch ? docMatch[1].trim() : ''

      return {
        content: `根据知识库中的信息，关于"${userMessage}"的回答：\n\n${docs ? `相关内容显示：\n${docs}\n\n` : ''}这是基于知识库检索生成的参考回答。${this.config.provider === 'mock' ? '\n\n（当前使用模拟模式，可在配置中设置真实的 LLM 服务）' : ''}`,
        usage: {
          promptTokens: 100,
          completionTokens: 50,
          totalTokens: 150
        }
      }
    }

    // 非 RAG 场景：返回配置引导提示
    return {
      content: `关于"${userMessage}"的回答：\n\n当前使用模拟模式。请配置 LLM 服务（Ollama 或 OpenAI）以获得真实的 AI 回答。\n\n配置方式：在 .env 文件中设置：\n- RAG_PROVIDER=ollama 或 openai\n- RAG_ENDPOINT=http://localhost:11434\n- RAG_MODEL=llama2\n- RAG_API_KEY=your-key`,
      usage: {
        promptTokens: 50,
        completionTokens: 30,
        totalTokens: 80
      }
    }
  }

  /**
   * Mock 流式聊天
   * 复用 chatMock 得到完整文本，再按词切分并延时逐词 yield，模拟流式效果
   */
  private async *streamMock(messages: ChatMessage[]): AsyncGenerator<string> {
    const result = await this.chatMock(messages)
    const words = result.content.split(/(\s+)/) // 按空白拆分，保留分隔符
    for (const word of words) {
      yield word
      await new Promise(r => setTimeout(r, 20)) // 每词间隔 20ms，模拟真实打字
    }
  }
}
