/**
 * 数据迁移接口
 * 接口路径: POST /api/migrate
 * 功能说明:
 *   - 将原有的 JSON 文件数据迁移到 SQLite 数据库
 *   - 文件记录从 .records.json 迁移到 files 表
 *   - RAG 索引从 .rag-index.json 迁移到 rag_index 表
 *   - 向量数据需要重新索引（ChromaDB 使用不同 embedding 模型）
 */
import { defineEventHandler } from 'h3'
import path from 'node:path'
import { migrateFromJson } from '../utils/migrate'

export default defineEventHandler(() => {
  const config = useRuntimeConfig()
  // 优先用环境变量兜底（Nuxt runtimeConfig 序列化可能不完整）
  const envUploadDir = process.env.NUXT_UPLOADDIR || process.env.NUXT_UPLOAD_DIR || process.env.UPLOAD_DIR
  const rawDir = envUploadDir || config.uploadDir
  const uploadDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(rawDir)

  const result = migrateFromJson(uploadDir)

  return {
    success: true,
    message: '数据迁移完成。请注意：向量数据需要重新建立 RAG 索引',
    ...result
  }
})
