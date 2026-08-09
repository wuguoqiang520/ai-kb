/**
 * 文件列表查询接口
 * 接口路径: GET /api/files
 * 功能说明:
 *   - 从 SQLite 数据库读取全部文件记录
 *   - 格式化文件大小、上传时间、图标等展示信息
 *   - 返回文件总数与文件列表
 */
import { defineEventHandler, setHeader } from 'h3'
import path from 'node:path'
import { formatFileSize, getFileIcon } from '../utils/fileUtils'
import { getAllFiles } from '../utils/database'

export default defineEventHandler((event) => {
  // 读取运行时配置；优先用环境变量兜底（Nuxt runtimeConfig 序列化可能不完整）
  const config = useRuntimeConfig()
  const envUploadDir = process.env.NUXT_UPLOADDIR || process.env.NUXT_UPLOAD_DIR || process.env.UPLOAD_DIR
  const rawDir = envUploadDir || config.uploadDir
  const uploadDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(rawDir)

  // 禁止客户端缓存，确保每次都拿到最新文件列表
  setHeader(event, 'Cache-Control', 'no-store')

  // 从 SQLite 数据库读取文件记录（已按上传时间倒序）
  const records = getAllFiles(uploadDir)

  // 映射为前端展示所需的字段结构
  const files = records.map(record => ({
    id: record.id,
    originalName: record.originalName,
    size: record.size || 0,
    sizeFormatted: formatFileSize(record.size || 0),                          // 格式化后的大小字符串
    mimeType: record.mimeType,
    icon: getFileIcon(record.mimeType),                                       // 根据 MIME 类型匹配的图标
    uploadedAt: record.uploadedAt,
    uploadedAtFormatted: new Date(record.uploadedAt).toLocaleString('zh-CN') // 本地化后的上传时间
  }))

  return {
    success: true,
    total: files.length,
    files
  }
})
