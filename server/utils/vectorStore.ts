/**
 * 向量存储模块 — TF-IDF 纯 Node 版本
 *
 * 纯 TypeScript 实现，**零外部服务依赖**（不需要 Python / ChromaDB）：
 * - 文本块分词（CJK 中文 2/3-gram + 英文空白分词）
 * - TF-IDF 向量化 + 余弦相似度检索
 * - 持久化到本地 JSON 文件（.vector-store.json）
 *
 * 在项目角色：作为 RAG 引擎的检索层，承接 textExtractor 产出的文本块，
 * 为 ragEngine 的 query 方法提供 top-K 相关文档检索能力。
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Chunk } from './textExtractor'

/**
 * 检索结果接口
 * 表示一次相似度检索返回的单条结果
 */
export interface SearchResult {
  chunkId: string                         // 文本块 ID
  docId: string                           // 所属文档 ID
  content: string                         // 文本块内容
  score: number                           // 与查询的相似度得分
  metadata?: Record<string, any>          // 附加元数据
}

/** 持久化结构：单个条目 */
interface StoreEntry {
  chunkId: string
  docId: string
  content: string
  metadata?: Record<string, any>
  terms: Record<string, number>           // 该文档的 term -> tf 频率
}

/** 持久化文件结构 */
interface PersistedStore {
  entries: StoreEntry[]
  docFreq: Record<string, number>         // term -> 出现过该词的文档数
  // 注意：IDF 在搜索时基于 docFreq + entries.length 实时计算，
  // 保证即使 vocabulary 扩展也能得到统一维度
}

/** 持久化文件名 */
const STORE_FILE = '.vector-store.json'

// ==================== 分词 ====================

/**
 * 文本分词：兼顾 CJK 字符的 N-gram 与英文空白分词
 * - ASCII 连续字符按空白/标点切词，统一小写
 * - CJK 字符用 2-gram + 3-gram 组合成 token，保留足够上下文
 */
export function tokenize(text: string): string[] {
  if (!text) return []
  const tokens: string[] = []

  // 按 CJK 与非 CJK 分段处理
  const segments = text.split(/([\u4e00-\u9fa5]+)/)

  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s]
    if (!seg) continue

    if (/[\u4e00-\u9fa5]/.test(seg)) {
      // CJK 段：2-gram + 3-gram
      for (let i = 0; i < seg.length - 1; i++) {
        tokens.push(seg.slice(i, i + 2))
      }
      for (let i = 0; i < seg.length - 2; i++) {
        tokens.push(seg.slice(i, i + 3))
      }
    } else {
      // 非 CJK 段：小写后按非字母数字切分，过滤长度 2 以下短词
      const words = seg.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 2)
      for (const w of words) tokens.push(w)
    }
  }

  return tokens
}

/**
 * 统计 term -> 出现次数（tf 原始频率）
 */
function termFreq(tokens: string[]): Record<string, number> {
  const tf: Record<string, number> = {}
  for (const t of tokens) {
    tf[t] = (tf[t] || 0) + 1
  }
  return tf
}

// ==================== 向量存储类 ====================

/**
 * 向量存储类（TF-IDF + 余弦相似度）
 * 纯 Node 实现，无外部服务依赖
 */
export class VectorStore {
  private storePath: string
  private entries: StoreEntry[] = []
  private docFreq: Record<string, number> = {}

  /**
   * 构造函数
   * @param storageDir 持久化文件所在目录（通常是 uploadDir）
   */
  constructor(storageDir: string) {
    this.storePath = path.join(storageDir, STORE_FILE)
    this.load()
  }

  /** 从磁盘加载持久化数据 */
  private load(): void {
    try {
      if (fs.existsSync(this.storePath)) {
        const raw = fs.readFileSync(this.storePath, 'utf-8')
        const data = JSON.parse(raw)
        // 兼容新老格式：新格式 {entries, docFreq}；老格式是顶层数组（已废弃，需要重建索引）
        if (Array.isArray(data?.entries) && data?.docFreq && typeof data.docFreq === 'object') {
          this.entries = data.entries
          this.docFreq = data.docFreq
          // #region debug-point vector-load-success
          console.log(`[DEBUG-VECTOR] load() from ${this.storePath}: entries=${this.entries.length}, docFreqTerms=${Object.keys(this.docFreq).length}`)
          // #endregion
        } else if (Array.isArray(data)) {
          // 老格式数组：跳过，向量数据会在下次重新建索引时生成
          console.log('[VectorStore] 检测到旧版 .vector-store.json，跳过加载，请重新建立 RAG 索引')
          this.entries = []
          this.docFreq = {}
        } else {
          // #region debug-point vector-load-empty
          console.log(`[DEBUG-VECTOR] load() from ${this.storePath}: invalid format, entries=[]`)
          // #endregion
          this.entries = []
          this.docFreq = {}
        }
      } else {
        // #region debug-point vector-load-nofile
        console.log(`[DEBUG-VECTOR] load(): file not found at ${this.storePath}, entries=[]`)
        // #endregion
      }
    } catch (_) {
      // 文件损坏则从空库重建，避免启动崩溃
      // #region debug-point vector-load-error
      console.log(`[DEBUG-VECTOR] load() error, resetting to empty store`)
      // #endregion
      this.entries = []
      this.docFreq = {}
    }
  }

  /** 保存到磁盘 */
  private save(): void {
    const dir = path.dirname(this.storePath)
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    const data: PersistedStore = {
      entries: this.entries,
      docFreq: this.docFreq
    }
    fs.writeFileSync(this.storePath, JSON.stringify(data), 'utf-8')
  }

  /**
   * 批量添加文本块到向量存储
   * @param chunks 文本块数组
   * @param docId 所属文档 ID
   */
  async addChunks(chunks: Chunk[], docId: string): Promise<void> {
    if (chunks.length === 0) return

    for (const chunk of chunks) {
      const tokens = tokenize(chunk.content)
      const tf = termFreq(tokens)
      const terms = Object.keys(tf)

      // docFreq 增量更新：该 chunk 中首次出现的 term 贡献 +1
      for (const term of terms) {
        if (!this.docFreq[term]) {
          this.docFreq[term] = 0
        }
      }
      // 按词条去重（一个 chunk 中同一词出现多次只算一次 df）
      const uniqueTerms = new Set(terms)
      for (const term of uniqueTerms) {
        this.docFreq[term] += 1
      }

      this.entries.push({
        chunkId: chunk.id,
        docId,
        content: chunk.content,
        metadata: chunk.metadata,
        terms: tf
      })
    }

    // #region debug-point vector-add-chunks
    console.log(`[DEBUG-VECTOR] addChunks: docId=${docId}, added=${chunks.length} chunks, totalEntries=${this.entries.length}, totalTerms=${Object.keys(this.docFreq).length}`)
    // #endregion

    this.save()
  }

  /**
   * 检索与查询最相似的 top-K 个文本块
   * @param query 查询文本
   * @param topK 返回结果数量，默认 5
   * @returns 按相似度降序排列的检索结果数组
   */
  async search(query: string, topK: number = 5): Promise<SearchResult[]> {
    if (this.entries.length === 0) return []

    const queryTokens = tokenize(query)
    if (queryTokens.length === 0) return []

    const queryTf = termFreq(queryTokens)
    const N = this.entries.length

    // 构建"统一词汇表"：query 的所有词 + 现有 docFreq 中出现的词
    // 这保证了 query 向量与每个 doc 向量维度一致
    const vocabSet = new Set<string>([
      ...Object.keys(queryTf),
      ...Object.keys(this.docFreq)
    ])
    const vocab = Array.from(vocabSet)

    // 预计算每个词的 IDF
    const idfMap: Record<string, number> = {}
    for (const term of vocab) {
      const df = this.docFreq[term] || 0
      // 平滑 IDF，避免 df=0 时无穷大
      idfMap[term] = Math.log((N + 1) / (df + 1)) + 1
    }

    // 计算 query TF-IDF 向量（稀疏表示即可，最后做整体模长归一化）
    const queryVec: Record<string, number> = {}
    let queryNormSq = 0
    for (const term of Object.keys(queryTf)) {
      const tfidf = queryTf[term] * (idfMap[term] || 0)
      queryVec[term] = tfidf
      queryNormSq += tfidf * tfidf
    }
    const queryNorm = Math.sqrt(queryNormSq) || 1

    // 计算每个 doc 与 query 的余弦相似度
    const scores: Array<{ entry: StoreEntry; score: number }> = []
    for (const entry of this.entries) {
      let dot = 0
      let docNormSq = 0
      const docTerms = entry.terms

      // 统一 vocab 下 doc 向量的模长
      for (const term of Object.keys(docTerms)) {
        const docTfidf = docTerms[term] * (idfMap[term] || 0)
        docNormSq += docTfidf * docTfidf
        // 如果 query 也有这个词，加到点积
        if (queryVec[term] !== undefined) {
          dot += docTfidf * queryVec[term]
        }
      }
      // vocab 中其他词（doc 没出现的）分量都是 0，不贡献

      const docNorm = Math.sqrt(docNormSq) || 1
      const cosine = dot / (queryNorm * docNorm)
      // 余弦相似度范围 [-1, 1]，过滤负值
      scores.push({ entry, score: cosine > 0 ? cosine : 0 })
    }

    // 按相似度降序，取 topK
    scores.sort((a, b) => b.score - a.score)
    const top = scores.slice(0, topK).filter(s => s.score > 0)

    return top.map(s => ({
      chunkId: s.entry.chunkId,
      docId: s.entry.docId,
      content: s.entry.content,
      score: s.score,
      metadata: s.entry.metadata
    }))
  }

  /**
   * 根据文档 ID 删除该文档的所有向量条目
   * 注意：删除时 docFreq 不会回退（这是检索领域的常见折中，避免统计不准，
   * 影响可接受，重建索引时会被清理）
   * @param docId 文档 ID
   */
  async removeByDocId(docId: string): Promise<void> {
    const before = this.entries.length
    this.entries = this.entries.filter(e => e.docId !== docId)
    if (this.entries.length !== before) {
      // 重建 docFreq：重新统计（避免删除后出现"虚高"的 df）
      this.docFreq = {}
      for (const entry of this.entries) {
        const uniqueTerms = new Set(Object.keys(entry.terms))
        for (const term of uniqueTerms) {
          this.docFreq[term] = (this.docFreq[term] || 0) + 1
        }
      }
      this.save()
    }
  }

  /**
   * 获取向量存储的统计信息
   * @returns 总条目数与唯一文档数
   */
  async getStats(): Promise<{ totalEntries: number; uniqueDocs: number }> {
    const docIds = new Set<string>()
    for (const e of this.entries) docIds.add(e.docId)
    return {
      totalEntries: this.entries.length,
      uniqueDocs: docIds.size
    }
  }

  /**
   * 获取指定文档的文本块数量
   * @param docId 文档 ID
   * @returns 该文档的文本块数量
   */
  async countChunksForDoc(docId: string): Promise<number> {
    let n = 0
    for (const e of this.entries) {
      if (e.docId === docId) n++
    }
    return n
  }

  /**
   * 获取指定文档的所有文本块（用于兜底场景）
   * @param docId 文档 ID
   * @param limit 最多返回数量，默认 3
   * @returns 该文档的文本块列表（按原始顺序）
   */
  async getChunksByDocId(docId: string, limit: number = 3): Promise<SearchResult[]> {
    const chunks: SearchResult[] = []
    for (const e of this.entries) {
      if (e.docId === docId) {
        chunks.push({
          chunkId: e.chunkId,
          docId: e.docId,
          content: e.content,
          score: 0.1,
          metadata: e.metadata
        })
        if (chunks.length >= limit) break
      }
    }
    return chunks
  }
}

/** 默认单例向量存储实例 + 记录其创建时的目录 */
let defaultStore: VectorStore | null = null
let defaultStoreDir: string | null = null

/**
 * 获取默认的向量存储单例
 * @param storageDir 持久化目录（通常是 uploadDir）
 * @returns VectorStore 实例
 */
export function getDefaultVectorStore(storageDir: string): VectorStore {
  const absDir = path.isAbsolute(storageDir) ? storageDir : path.resolve(storageDir)
  if (!defaultStore || defaultStoreDir !== absDir) {
    if (defaultStore && defaultStoreDir !== absDir) {
      console.warn(`[VectorStore] 目录从 ${defaultStoreDir} 变更为 ${absDir}，重建向量存储`)
    }
    // #region debug-point vector-create
    console.log(`[DEBUG-VECTOR] getDefaultVectorStore: creating new instance for dir=${absDir}`)
    // #endregion
    defaultStore = new VectorStore(absDir)
    defaultStoreDir = absDir
  }
  return defaultStore
}

/**
 * 重置默认单例（用于测试隔离 / 重建场景）
 */
export function resetDefaultStore(): void {
  defaultStore = null
  defaultStoreDir = null
}
