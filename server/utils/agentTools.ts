/**
 * Agent 工具集定义
 *
 * 将知识库检索、文档列表、计算器、时间查询封装为 LLM 可调用的工具（Function Calling）。
 * 这是项目从 RAG 升级为 Agent 的核心：LLM 不再只做"阅读理解"，
 * 而能自主决定调用哪个工具、按需获取信息后再组织回答。
 *
 * 工具列表：
 * 1. search_knowledge_base - 检索知识库（复用 TF-IDF 向量检索）
 * 2. list_documents        - 列出已索引文档
 * 3. calculate             - 数学表达式计算
 * 4. get_current_datetime  - 获取当前北京时间
 */
import { getDefaultVectorStore } from './vectorStore'
import { getAllRAGIndex } from './database'

/** 工具接口：OpenAI Function Calling 兼容 */
export interface Tool {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, any>
  }
  execute: (args: any) => Promise<string>
}

/**
 * 创建工具集
 * 闭包持有 uploadDir 上下文，工具内部访问向量库与 SQLite 索引
 * @param uploadDir 上传目录（向量库与 SQLite 持久化目录）
 */
export function createTools(uploadDir: string): Tool[] {
  const vectorStore = getDefaultVectorStore(uploadDir)

  return [
    {
      type: 'function',
      function: {
        name: 'search_knowledge_base',
        description: '在知识库中检索与问题相关的文档内容。当用户询问知识库中的信息、或需要查询已上传文档时使用此工具。',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: '检索关键词或问题' }
          },
          required: ['query']
        }
      },
      async execute(args: any) {
        const query = args?.query || ''
        let results = await vectorStore.search(query, 5)
        // 兜底：检索为空且知识库有文档时，取首文档片段
        if (results.length === 0) {
          const all = getAllRAGIndex(uploadDir)
          if (all.length > 0) {
            results = await vectorStore.getChunksByDocId(all[0].docId, 3)
          }
        }
        if (results.length === 0) return '知识库为空或未检索到相关内容。'
        return results
          .map((r, i) => `${i + 1}. [相关度 ${(r.score * 100).toFixed(0)}%] ${r.content}`)
          .join('\n')
      }
    },
    {
      type: 'function',
      function: {
        name: 'list_documents',
        description: '列出知识库中所有已索引的文档。当用户想知道知识库有哪些文档时使用。',
        parameters: { type: 'object', properties: {} }
      },
      async execute() {
        const docs = getAllRAGIndex(uploadDir)
        if (docs.length === 0) return '知识库暂无已索引文档。'
        return docs.map((d, i) => `${i + 1}. ${d.fileName}`).join('\n')
      }
    },
    {
      type: 'function',
      function: {
        name: 'calculate',
        description: '计算数学表达式，支持加减乘除和括号。当用户需要数学计算时使用。',
        parameters: {
          type: 'object',
          properties: {
            expression: { type: 'string', description: '数学表达式，如 "1+2*3" 或 "(10+5)/3"' }
          },
          required: ['expression']
        }
      },
      async execute(args: any) {
        const raw = args?.expression || ''
        // 安全过滤：仅保留数字与运算符，防止代码注入
        const expr = raw.replace(/[^0-9+\-*/().\s]/g, '')
        if (!expr.trim()) return `无法计算: ${raw}`
        try {
          const result = Function(`"use strict"; return (${expr})`)()
          return `${raw} = ${result}`
        } catch (e: any) {
          return `计算失败: ${e.message}`
        }
      }
    },
    {
      type: 'function',
      function: {
        name: 'get_current_datetime',
        description: '获取当前日期和时间（北京时间）。当用户询问今天日期、现在几点等时间相关问题时使用。',
        parameters: { type: 'object', properties: {} }
      },
      async execute() {
        const now = new Date()
        return `当前时间：${now.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}（北京时间）`
      }
    }
  ]
}

/** 导出工具的 schema（去除 execute，供 LLM 请求使用） */
export function getToolSchemas(tools: Tool[]) {
  return tools.map(t => ({ type: t.type, function: t.function }))
}

/** 按名称查找工具 */
export function findTool(tools: Tool[], name: string): Tool | undefined {
  return tools.find(t => t.function.name === name)
}
