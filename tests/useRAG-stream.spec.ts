import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useRAG } from '../composables/useRAG'

function sseEvent(type: string, data: unknown): string {
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`
}

describe('useRAG 流式对话', () => {
  const { messages, askAgent, sendAgentQuestion, queuedCount, clearMessages } = useRAG()

  beforeEach(() => {
    clearMessages()
    vi.unstubAllGlobals()
  })

  it('askAgent 能拼装 token 流并把 snake_case usage 转成 camelCase', async () => {
    const stream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()
        controller.enqueue(encoder.encode(
          sseEvent('tool_start', { type: 'tool_start', name: 'calculate', args: { expression: '1+1' } }) +
          sseEvent('tool_end', { type: 'tool_end', name: 'calculate', result: '1+1 = 2' }) +
          sseEvent('token', { type: 'token', content: '结果是 2' }) +
          sseEvent('done', { type: 'done', usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } })
        ))
        controller.close()
      }
    })

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: stream
    }))

    const ok = await askAgent('计算 1+1')
    expect(ok).toBe(true)
    expect(messages.value).toHaveLength(2)

    const assistant = messages.value[1]
    expect(assistant.content).toBe('结果是 2')
    expect(assistant.toolCalls).toHaveLength(1)
    expect(assistant.toolCalls?.[0]).toMatchObject({
      name: 'calculate',
      status: 'done',
      result: '1+1 = 2'
    })
    expect(assistant.usage).toEqual({
      promptTokens: 10,
      completionTokens: 2,
      totalTokens: 12
    })
  })

  it('AI 回复期间发送的问题会排队并在回复结束后自动处理', async () => {
    let releaseFirst!: () => void
    const firstClosed = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const firstStream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()
        controller.enqueue(encoder.encode(sseEvent('token', { type: 'token', content: '第一段' })))
        firstClosed.then(() => {
          controller.enqueue(encoder.encode(sseEvent('done', { type: 'done', usage: {} })))
          controller.close()
        })
      }
    })

    const secondStream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()
        controller.enqueue(encoder.encode(sseEvent('token', { type: 'token', content: '第二段' })))
        controller.enqueue(encoder.encode(sseEvent('done', { type: 'done', usage: {} })))
        controller.close()
      }
    })

    let fetchCalls = 0
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
      fetchCalls += 1
      return {
        ok: true,
        status: 200,
        body: fetchCalls === 1 ? firstStream : secondStream
      }
    }))

    const first = sendAgentQuestion('第一个问题')
    await vi.waitFor(() => expect(fetchCalls).toBe(1))
    expect(messages.value).toHaveLength(2)
    expect(queuedCount.value).toBe(0)

    const second = sendAgentQuestion('第二个问题')
    expect(queuedCount.value).toBe(1)
    expect(messages.value).toHaveLength(2)

    releaseFirst()
    await Promise.all([first, second])

    expect(queuedCount.value).toBe(0)
    expect(messages.value).toHaveLength(4)
    expect(messages.value[2].content).toBe('第二个问题')
    expect(messages.value[3].content).toBe('第二段')
  })

  it('SSE error 事件只显示兜底文案，不暴露原始错误', async () => {
    const stream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder()
        controller.enqueue(encoder.encode(
          sseEvent('error', { type: 'error', message: 'LLM API error: 503 Service Unavailable' })
        ))
        controller.close()
      }
    })

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: stream
    }))

    const ok = await askAgent('测试问题')
    expect(ok).toBe(true)
    expect(messages.value).toHaveLength(2)
    expect(messages.value[1].content).toContain('服务暂时')
    expect(messages.value[1].content).not.toContain('503')
  })

  it('fetch 失败时显示兜底文案而不是原始错误', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('LLM API error: 503 Service Unavailable')))

    const ok = await askAgent('测试问题')
    expect(ok).toBe(false)
    expect(messages.value).toHaveLength(2)
    expect(messages.value[1].content).toContain('服务暂时')
    expect(messages.value[1].content).not.toContain('503')
  })
})
