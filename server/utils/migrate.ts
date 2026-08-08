/**
 * 数据迁移脚本
 *
 * 将原有的 JSON 文件数据（.records.json / .rag-index.json）迁移到 SQLite 数据库
 *
 * 使用方法：
 *   npx tsx server/utils/migrate.ts
 *
 * 或在 Nuxt dev 环境下通过 API 触发：
 *   GET /api/migrate
 */
import fs from 'node:fs'
import path from 'node:path'
import { getDatabase, insertFile, upsertRAGIndex, type RAGIndexRecord } from './database'
import type { FileRecord } from './fileUtils'

/**
 * 执行迁移
 * @param uploadDir 上传目录路径
 * @returns 迁移结果统计
 */
export function migrateFromJson(uploadDir: string): {
  filesMigrated: number
  ragIndexMigrated: number
  skipped: string[]
} {
  const result = {
    filesMigrated: 0,
    ragIndexMigrated: 0,
    skipped: [] as string[]
  }

  // 初始化数据库（创建表）
  getDatabase(uploadDir)

  // 1. 迁移 .records.json -> files 表
  const recordsPath = path.join(uploadDir, '.records.json')
  if (fs.existsSync(recordsPath)) {
    try {
      const records: FileRecord[] = JSON.parse(fs.readFileSync(recordsPath, 'utf-8'))
      for (const record of records) {
        try {
          insertFile(uploadDir, record)
          result.filesMigrated++
        } catch {
          // 主键冲突说明已迁移过，跳过
          result.skipped.push(`file: ${record.id}`)
        }
      }
      console.log(`[迁移] 文件记录: ${result.filesMigrated} 条已导入`)
    } catch (e) {
      console.error('[迁移] 读取 .records.json 失败:', e)
    }
  } else {
    console.log('[迁移] .records.json 不存在，跳过文件记录迁移')
  }

  // 2. 迁移 .rag-index.json -> rag_index 表
  const ragIndexPath = path.join(uploadDir, '.rag-index.json')
  if (fs.existsSync(ragIndexPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(ragIndexPath, 'utf-8'))
      const ragRecords: RAGIndexRecord[] = Object.values(data)
      for (const record of ragRecords) {
        try {
          upsertRAGIndex(uploadDir, record)
          result.ragIndexMigrated++
        } catch (e) {
          result.skipped.push(`rag_index: ${record.docId}`)
        }
      }
      console.log(`[迁移] RAG 索引记录: ${result.ragIndexMigrated} 条已导入`)
    } catch (e) {
      console.error('[迁移] 读取 .rag-index.json 失败:', e)
    }
  } else {
    console.log('[迁移] .rag-index.json 不存在，跳过 RAG 索引迁移')
  }

  // 注意：向量数据（.vector-store.json）不需要重新索引
  // 新方案使用相同的 TF-IDF + CJK N-gram 分词，可直接复用
  // 但如果是从旧 ChromaDB 方案迁回，可能需要到问答页面重新建索引
  console.log('\n[迁移] 完成。')
  console.log('[迁移] 如问答无法检索，请在管理页面重新建立 RAG 索引。')

  return result
}

// 说明：此模块提供给 Nuxt API 路由（/api/migrate）调用
// 如需直接在命令行迁移，可运行：
//   node -e "const m = require('./run-migrate.cjs');" 或使用 migrate.post.ts 接口
