/**
 * RAG（Retrieval-Augmented Generation）引擎模块
 *
 * 项目核心模块，串联「文本提取 + 向量检索 + LLM 生成」三大环节，对外提供：
 * - indexFile()：将上传的文件提取文本、分块并向量化入库
 * - query()：基于用户问题检索相关文档块，再交给 LLM 生成回答
 * - 辅助方法：索引文档列表查询、删除索引、统计信息
 *
 * 存储层已迁移至：
 * - SQLite（database.ts，Node 22 内置 node:sqlite）：文件元数据 + RAG 索引元数据
 * - 本地 JSON（vectorStore.ts，TF-IDF 纯 Node 实现）：向量数据与余弦相似度检索
 *
 * 在项目角色：作为知识库问答应用的中枢，由 Nuxt 服务端 API 路由调用，
 * 向上承接文件上传与用户提问，向下协调 textExtractor / vectorStore / llmProvider。
 */
import fs from 'node:fs'
import path from 'node:path'
import { extractTextFromFile } from './textExtractor'
import { VectorStore, getDefaultVectorStore, type SearchResult } from './vectorStore'
import { LLMProvider, type ChatMessage } from './llmProvider'
import {
  getFileById,
  upsertRAGIndex,
  getAllRAGIndex,
  getRAGIndexById,
  deleteRAGIndex
} from './database'

/**
 * RAG 引擎配置接口
 */
export interface RAGConfig {
  uploadDir: string       // 上传目录路径（同时也是向量存储与 SQLite 的持久化目录）
  llmProvider?: string    // LLM 提供商（ollama/openai/tokenrhythm/mock）
  llmEndpoint?: string    // LLM 服务地址
  llmModel?: string       // LLM 模型名称
  llmApiKey?: string      // LLM API 密钥
}

/**
 * 文件索引结果接口
 * 描述一次 indexFile 操作的返回信息
 */
export interface IndexResult {
  success: boolean        // 是否索引成功
  docId: string           // 文档 ID
  chunksIndexed: number   // 实际入库的文本块数
  totalChars: number      // 提取的文本总字符数
  message: string         // 结果说明文案
}

/**
 * 问答查询结果接口
 * 描述一次 query 操作的返回信息
 */
export interface QueryResult {
  answer: string          // LLM 生成的回答
  sources: Array<{        // 引用的来源文档块
    docId: string         // 文档 ID
    fileName: string      // 文件名
    content: string       // 文本块内容
    score: number         // 相似度得分
  }>
  usage?: {               // token 用量（可选）
    promptTokens: number
    completionTokens: number
    totalTokens: number
  }
}

/**
 * RAG 引擎类
 * 整合向量存储与 LLM 提供商，完成索引与问答流程
 */
export class RAGEngine {
  private vectorStore: VectorStore                       // 向量存储实例（TF-IDF + JSON）
  private llmProvider: LLMProvider                       // LLM 提供商实例
  private uploadDir: string                              // 上传目录 / 持久化目录

  /**
   * 构造函数
   * 初始化向量存储、LLM 提供商
   * @param config RAG 配置
   */
  constructor(config: RAGConfig) {
    this.uploadDir = config.uploadDir
    // 向量存储也放在 uploadDir 下，统一持久化目录
    this.vectorStore = getDefaultVectorStore(config.uploadDir)
    this.llmProvider = new LLMProvider({
      provider: (config.llmProvider as any) || 'mock',        // 默认 mock 模式
      endpoint: config.llmEndpoint,
      model: config.llmModel,
      apiKey: config.llmApiKey
    })
  }

  /**
   * 索引单个文件
   * 流程：校验类型 -> 从 SQLite 查找文件路径 -> 重建索引(若已存在) -> 提取文本 -> 入向量库 -> 更新 SQLite 索引表
   * @param fileId 文件 ID（同时作为 docId）
   * @param originalName 原始文件名
   * @returns 索引结果
   */
  async indexFile(fileId: string, originalName: string): Promise<IndexResult> {
    const ext = path.extname(originalName).toLowerCase()
    // 支持索引的扩展名白名单
    const supportedExts = ['.txt', '.md', '.json', '.csv', '.html', '.css', '.js', '.ts', '.py', '.java', '.pdf', '.docx', '.doc']

    if (!supportedExts.includes(ext)) {
      return {
        success: false,
        docId: fileId,
        chunksIndexed: 0,
        totalChars: 0,
        message: `不支持的文件类型: ${ext}`
      }
    }

    // 统一把 this.uploadDir 转绝对，避免多层嵌套调用时工作目录漂移
    const absUploadDir = path.isAbsolute(this.uploadDir) ? this.uploadDir : path.resolve(this.uploadDir)

    // 从 SQLite 数据库查找文件记录（database.ts 已保证返回的 record.path 是绝对路径）
    const record = getFileById(absUploadDir, fileId)
    let filePath = record?.path || ''
    // 双保险：再做一次 resolve（兼容极端情况）
    if (filePath && !path.isAbsolute(filePath)) {
      filePath = path.resolve(absUploadDir, '..', filePath)
    }

    // #region debug-point rag-index-file-check
    console.log(`[DEBUG-RAG] indexFile: fileId=${fileId}, absUploadDir=${absUploadDir}, recordFound=${!!record}, filePath=${filePath || '(空)'}, existsOnDisk=${filePath ? fs.existsSync(filePath) : false}`)
    // #endregion

    if (!filePath || !fs.existsSync(filePath)) {
      return {
        success: false,
        docId: fileId,
        chunksIndexed: 0,
        totalChars: 0,
        message: `文件不存在 (path: ${filePath || '(空)'})`
      }
    }

    // 若该文档已索引过，先移除旧索引，避免重复
    if (getRAGIndexById(this.uploadDir, fileId)) {
      await this.vectorStore.removeByDocId(fileId)
    }

    try {
      // 提取文本并分块
      const extracted = await extractTextFromFile(filePath, originalName, fileId)

      // #region debug-point rag-extraction-result
      console.log(`[DEBUG-RAG] extractTextFromFile: fileId=${fileId}, totalChars=${extracted.totalChars}, chunksCount=${extracted.chunks.length}`)
      if (extracted.chunks.length > 0) {
        console.log(`[DEBUG-RAG] firstChunk preview: "${extracted.chunks[0].content.slice(0, 100)}..."`)
      }
      // #endregion

      if (extracted.chunks.length === 0) {
        return {
          success: false,
          docId: fileId,
          chunksIndexed: 0,
          totalChars: 0,
          message: '文件内容为空或无法解析'
        }
      }

      // 将文本块加入 ChromaDB 向量存储
      await this.vectorStore.addChunks(extracted.chunks, fileId)

      // 记录索引元数据到 SQLite
      upsertRAGIndex(this.uploadDir, {
        docId: fileId,
        fileName: originalName,
        indexedAt: new Date().toISOString()
      })

      return {
        success: true,
        docId: fileId,
        chunksIndexed: extracted.chunks.length,
        totalChars: extracted.totalChars,
        message: `成功索引 ${extracted.chunks.length} 个文本块`
      }
    } catch (error: any) {
      return {
        success: false,
        docId: fileId,
        chunksIndexed: 0,
        totalChars: 0,
        message: `索引失败: ${error.message}`
      }
    }
  }

  /**
   * 基于问题进行 RAG 问答
   * 流程：向量检索 top-K -> 拼装上下文 -> 构造 system prompt -> 调用 LLM 生成回答
   * @param question 用户问题
   * @param chatHistory 历史对话（可选），用于多轮问答
   * @returns 问答结果（含回答与引用来源）
   */
  async query(question: string, chatHistory?: Array<{ role: string; content: string }>): Promise<QueryResult> {
    const topK = 5
    // 检索与问题最相关的文本块（ChromaDB 语义检索）
    let results = await this.vectorStore.search(question, topK)

    // 兜底：模糊短问句可能检索不到任何结果，若知识库有文档则取首文档前3块兜底
    const allRAGIndex = getAllRAGIndex(this.uploadDir)
    let isFallback = false
    if (results.length === 0 && allRAGIndex.length > 0) {
      isFallback = true
      const firstDocId = allRAGIndex[0].docId
      results = await this.vectorStore.getChunksByDocId(firstDocId, 3)
      console.log(`[RAG] 检索为0，启用兜底：文档 ${allRAGIndex[0].fileName}，${results.length} 个文本块`)
    }

    // 从 SQLite 获取已索引文档元数据，组装来源信息
    const ragIndexMap = new Map(allRAGIndex.map(r => [r.docId, r]))

    const sources = results.map(r => {
      const docInfo = ragIndexMap.get(r.docId)
      return {
        docId: r.docId,
        fileName: docInfo?.fileName || r.docId,
        content: r.content,
        score: r.score
      }
    })

    // 拼装上下文文本：有结果时按编号列出，无结果时给出提示
    const contextText = results.length > 0
      ? results.map((r, i) => `${i + 1}. [${ragIndexMap.get(r.docId)?.fileName || r.docId}]: ${r.content}`).join('\n')
      : '（吴国强的知识库中暂未检索到相关内容）'

    // 构造系统提示词，约束 LLM 基于检索内容回答
    const fallbackHint = isFallback
      ? '注意：由于您的问题较为模糊，以下是知识库中已有的文档内容。请基于这些内容回答，如果能回答就直接回答，如果回答不了就请用户问得更具体。\n\n'
      : ''
    const systemPrompt = `你是小强问答助手，服务于吴国强的知识库。请基于检索到的相关文档内容来回答用户的问题。\n\n如果检索到的内容足以回答问题，请根据内容给出准确回答。\n如果检索到的内容不足以回答问题，请明确告知用户。\n\n${fallbackHint}检索到的相关文档：\n${contextText}`

    // 组装消息列表：system 在前，历史对话居中，当前问题最后
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt }
    ]

    if (chatHistory && chatHistory.length > 0) {
      for (const msg of chatHistory) {
        // 仅保留 user / assistant 角色的历史消息
        if (msg.role === 'user' || msg.role === 'assistant') {
          messages.push({ role: msg.role, content: msg.content })
        }
      }
    }

    messages.push({ role: 'user', content: question })

    try {
      // 调用 LLM 生成回答
      const response = await this.llmProvider.chat(messages)

      return {
        answer: response.content,
        sources: sources.filter(s => s.score > 0), // 过滤掉零分来源
        usage: response.usage
      }
    } catch (error: any) {
      // LLM 调用失败时返回降级回答，附带检索到的内容片段
      return {
        answer: `抱歉，生成回答时出现错误：${error.message}\n\n检索到的相关内容：\n${results.map((r, i) => `${i + 1}. ${r.content.slice(0, 100)}...`).join('\n')}`,
        sources: sources.filter(s => s.score > 0),
        usage: {
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0
        }
      }
    }
  }

  /**
   * 流式 RAG 问答（异步生成器）
   * 与 query() 逻辑相同，但通过 yield 逐步产出 token，实现打字机效果
   *
   * 产出的事件类型：
   * - { type: 'token', content: string }    — 文本片段
   * - { type: 'sources', sources: [...] }   — 引用来源
   * - { type: 'usage', usage: {...} }       — token 用量
   * - { type: 'error', message: string }    — 错误
   * - { type: 'done' }                      — 完成
   */
  async *queryStream(question: string, chatHistory?: Array<{ role: string; content: string }>): AsyncGenerator<{ type: string; [key: string]: any }> {
    const topK = 5
    let results = await this.vectorStore.search(question, topK)

    // 兜底：模糊短问句可能检索不到任何结果
    const allRAGIndex = getAllRAGIndex(this.uploadDir)
    let isFallback = false
    if (results.length === 0 && allRAGIndex.length > 0) {
      isFallback = true
      const firstDocId = allRAGIndex[0].docId
      results = await this.vectorStore.getChunksByDocId(firstDocId, 3)
      console.log(`[RAG] 检索为0，启用兜底：文档 ${allRAGIndex[0].fileName}，${results.length} 个文本块`)
    }

    const ragIndexMap = new Map(allRAGIndex.map(r => [r.docId, r]))
    const sources = results.map(r => {
      const docInfo = ragIndexMap.get(r.docId)
      return {
        docId: r.docId,
        fileName: docInfo?.fileName || r.docId,
        content: r.content,
        score: r.score
      }
    })

    const contextText = results.length > 0
      ? results.map((r, i) => `${i + 1}. [${ragIndexMap.get(r.docId)?.fileName || r.docId}]: ${r.content}`).join('\n')
      : '（吴国强的知识库中暂未检索到相关内容）'

    const fallbackHint = isFallback
      ? '注意：由于您的问题较为模糊，以下是知识库中已有的文档内容。请基于这些内容回答，如果能回答就直接回答，如果回答不了就请用户问得更具体。\n\n'
      : ''
    const systemPrompt = `你是小强问答助手，服务于吴国强的知识库。请基于检索到的相关文档内容来回答用户的问题。\n\n如果检索到的内容足以回答问题，请根据内容给出准确回答。\n如果检索到的内容不足以回答问题，请明确告知用户。\n\n${fallbackHint}检索到的相关文档：\n${contextText}`

    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt }
    ]

    if (chatHistory && chatHistory.length > 0) {
      for (const msg of chatHistory) {
        if (msg.role === 'user' || msg.role === 'assistant') {
          messages.push({ role: msg.role, content: msg.content })
        }
      }
    }
    messages.push({ role: 'user', content: question })

    try {
      let fullContent = ''
      for await (const chunk of this.llmProvider.streamChat(messages)) {
        fullContent += chunk
        yield { type: 'token', content: chunk }
      }

      // 从流式响应中估算 usage（LLM 流式不返回 usage，此处补一个估算）
      const promptTokens = Math.round(JSON.stringify(messages).length / 4)
      const completionTokens = Math.round(fullContent.length / 4)
      const usage = {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens
      }

      yield { type: 'sources', sources: sources.filter(s => s.score > 0) }
      yield { type: 'usage', usage }
      yield { type: 'done' }
    } catch (error: any) {
      yield { type: 'error', message: error.message }
      yield { type: 'sources', sources: sources.filter(s => s.score > 0) }
      yield { type: 'done' }
    }
  }

  /**
   * 获取已索引文档列表
   * @returns 文档元数据数组（含文本块数量）
   */
  async getIndexedDocs(): Promise<Array<{ docId: string; fileName: string; indexedAt: string; chunksCount: number }>> {
    const ragIndexRecords = getAllRAGIndex(this.uploadDir)
    const docs = []
    for (const doc of ragIndexRecords) {
      const chunksCount = await this.vectorStore.countChunksForDoc(doc.docId)
      docs.push({
        ...doc,
        chunksCount
      })
    }
    return docs
  }

  /**
   * 删除指定文档的索引
   * 同时清理向量数据与 SQLite 索引记录
   * @param docId 文档 ID
   */
  async removeDocIndex(docId: string): Promise<void> {
    await this.vectorStore.removeByDocId(docId) // 删除向量数据
    deleteRAGIndex(this.uploadDir, docId)       // 删除 SQLite 索引记录
  }

  /**
   * 获取 RAG 引擎的统计信息
   * @returns 文档总数与文本块总数
   */
  async getStats(): Promise<{ totalDocs: number; totalChunks: number }> {
    const ragIndexRecords = getAllRAGIndex(this.uploadDir)
    const stats = await this.vectorStore.getStats()
    return {
      totalDocs: ragIndexRecords.length,
      totalChunks: stats.totalEntries
    }
  }
}
