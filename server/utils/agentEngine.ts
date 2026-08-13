/**
 * Agent 引擎模块
 *
 * 将项目从 RAG（检索→生成单轮管线）升级为 Agent
 * （感知→决策→工具调用→观察→再决策循环）。
 *
 * 核心能力：
 * - LLM 自主决定调用哪个工具（Function Calling）
 * - 多轮工具调用循环（带最大轮次保护，防止死循环）
 * - 流式输出（SSE 事件：工具调用过程 + 最终回答逐 token）
 *
 * 与 RAGEngine 的区别：
 * - RAGEngine：固定管线，每次必检索→生成，LLM 只做"阅读理解"
 * - AgentEngine：LLM 决策，可调用多个工具，按需检索，能处理多步任务
 *
 * 流程：
 *   用户提问
 *     → LLM 决策是否调用工具
 *       → 是：执行工具 → 结果加入对话 → 再次 LLM 决策（循环）
 *       → 否：输出最终回答（逐 token 流式）
 */
import { LLMProvider, type AgentMessage, type ChatMessage } from './llmProvider'
import { createTools, getToolSchemas, findTool, type Tool } from './agentTools'

/** Agent 配置 */
export interface AgentConfig {
  uploadDir: string
  llmProvider?: string
  llmEndpoint?: string
  llmModel?: string
  llmApiKey?: string
  maxIterations?: number
}

/** 工具调用记录（前端展示用） */
export interface ToolCallLog {
  name: string
  args: any
  result: string
}

/** Agent 运行结果（非流式） */
export interface AgentResult {
  answer: string
  toolCalls: ToolCallLog[]
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number }
}

/**
 * SSE 流式事件类型
 * - start: 会话开始
 * - tool_start / tool_end: 工具调用过程
 * - token: 最终回答的文本片段
 * - done: 会话结束
 * - error: 错误
 */
export type AgentEvent =
  | { type: 'start' }
  | { type: 'tool_start'; name: string; args: any }
  | { type: 'tool_end'; name: string; result: string }
  | { type: 'token'; content: string }
  | { type: 'done'; usage?: any }
  | { type: 'error'; message: string }

/** Agent 系统提示词：约束 LLM 的工具使用与回答行为 */
const AGENT_SYSTEM_PROMPT = `你是知识库智能助手，能够通过调用工具来回答用户问题。

你可以使用以下工具：
1. search_knowledge_base - 检索知识库文档内容
2. list_documents - 列出知识库中的文档
3. calculate - 数学计算
4. get_current_datetime - 获取当前时间

工作原则：
- 根据问题判断是否需要调用工具，不要盲目调用
- 如果问题涉及知识库内容，先检索再回答
- 如果检索结果不足以回答，如实告知用户
- 回答要简洁清晰，引用检索到的内容时注明来源
- 不要编造知识库中不存在的信息`

export class AgentEngine {
  private llmProvider: LLMProvider
  private tools: Tool[]
  private maxIterations: number

  constructor(config: AgentConfig) {
    this.llmProvider = new LLMProvider({
      provider: (config.llmProvider as any) || 'mock',
      endpoint: config.llmEndpoint,
      model: config.llmModel,
      apiKey: config.llmApiKey
    })
    this.tools = createTools(config.uploadDir)
    this.maxIterations = config.maxIterations || 6
  }

  /**
   * 流式运行 Agent，产出 SSE 事件
   * Agent 循环：LLM 决策 → 工具调用 → 观察结果 → 再决策
   * @param question 用户问题
   * @param chatHistory 历史对话（可选）
   */
  async *runStream(
    question: string,
    chatHistory?: Array<{ role: string; content: string }>
  ): AsyncGenerator<AgentEvent> {
    // 组装消息：system 在前，历史居中，当前问题最后
    const messages: AgentMessage[] = [
      { role: 'system', content: AGENT_SYSTEM_PROMPT }
    ]
    if (chatHistory && chatHistory.length > 0) {
      for (const m of chatHistory) {
        if (m.role === 'user' || m.role === 'assistant') {
          messages.push({ role: m.role, content: m.content })
        }
      }
    }
    messages.push({ role: 'user', content: question })

    const toolSchemas = getToolSchemas(this.tools)

    yield { type: 'start' }

    let lastUsage: any

    for (let i = 0; i < this.maxIterations; i++) {
      let resp
      try {
        resp = await this.llmProvider.chatWithTools(messages, toolSchemas)
      } catch (err: any) {
        console.error('Agent LLM call failed:', err)
        yield { type: 'error', message: '服务暂时不可用，请稍后重试' }
        return
      }

      lastUsage = resp.usage

      // LLM 决定调用工具 → 执行并把结果加入对话，继续下一轮决策
      if (resp.toolCalls && resp.toolCalls.length > 0) {
        messages.push({
          role: 'assistant',
          content: resp.content,
          tool_calls: resp.toolCalls
        })

        for (const tc of resp.toolCalls) {
          const tool = findTool(this.tools, tc.function.name)
          let args: any = {}
          try {
            args = JSON.parse(tc.function.arguments || '{}')
          } catch {}

          yield { type: 'tool_start', name: tc.function.name, args }

          let result = '工具不存在'
          if (tool) {
            try {
              result = await tool.execute(args)
            } catch (e: any) {
              console.error(`Tool ${tc.function.name} failed:`, e)
              result = '工具执行失败，请稍后重试'
            }
          }

          // 结果截断，避免 SSE 过长
          yield { type: 'tool_end', name: tc.function.name, result: result.slice(0, 800) }

          messages.push({
            role: 'tool',
            content: result,
            tool_call_id: tc.id
          })
        }
        continue // 继续下一轮，让 LLM 观察工具结果
      }

      // 没有工具调用 → 最终回答，用流式 API 逐 token 产出
      // 先构建含工具结果的完整消息列表，用 streamChat 获取真实打字机效果
      const finalMessages: ChatMessage[] = messages.map(m => ({
        role: m.role === 'tool' ? 'user' : m.role, // tool 角色转为 user 兼容 chat 接口
        content: m.content || ''
      }))

      try {
        for await (const chunk of this.llmProvider.streamChat(finalMessages)) {
          yield { type: 'token', content: chunk }
        }
      } catch {
        // 流式失败则降级：用已有 content 逐字输出
        const content = resp.content || ''
        for (let j = 0; j < content.length; j += 2) {
          yield { type: 'token', content: content.slice(j, j + 2) }
          await new Promise(r => setTimeout(r, 15))
        }
      }

      yield { type: 'done', usage: lastUsage }
      return
    }

    // 达到最大思考轮次仍未给出最终回答
    yield { type: 'done', usage: lastUsage }
  }
}
