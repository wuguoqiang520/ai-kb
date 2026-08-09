/**
 * RAG 文档索引移除接口
 * 接口路径: DELETE /api/rag/docs/:id
 * 功能说明:
 *   - 根据文档 ID 移除其向量存储中的向量数据
 *   - 同时从 SQLite 数据库中删除 RAG 索引记录
 *   - 不影响上传目录中的原始文件
 *   - 返回操作结果
 */
import { defineEventHandler, getRouterParam } from 'h3'
import path from 'node:path'
import { RAGEngine } from '../../../utils/ragEngine'

export default defineEventHandler(async (event) => {
  // 读取运行时配置；优先用环境变量兜底（Nuxt runtimeConfig 序列化可能不完整）
  const config = useRuntimeConfig()
  const envUploadDir = process.env.NUXT_UPLOADDIR || process.env.NUXT_UPLOAD_DIR || process.env.UPLOAD_DIR
  const rawDir = envUploadDir || config.uploadDir
  const uploadDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(rawDir)
  // 从路由参数中获取文档 ID
  const docId = getRouterParam(event, 'id')

  // 校验 ID 是否存在（缺失时返回失败结果而非抛错）
  if (!docId) {
    return { success: false, message: '缺少文档 ID' }
  }

  // 实例化 RAG 引擎（用于删除索引）
  const engine = new RAGEngine({
    uploadDir
  })

  // 移除指定文档的向量索引数据
  await engine.removeDocIndex(docId)

  return {
    success: true,
    message: '已从知识库中移除文档索引'
  }
})
