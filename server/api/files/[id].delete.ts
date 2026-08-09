/**
 * 文件删除接口
 * 接口路径: DELETE /api/files/:id
 * 功能说明:
 *   - 根据文件 ID 从 SQLite 数据库查询文件记录
 *   - 删除磁盘上的物理文件
 *   - 从 SQLite 数据库中移除对应记录
 *   - 返回被删除文件的概要信息
 */
import { defineEventHandler, getRouterParam, createError } from 'h3'
import fs from 'node:fs'
import path from 'node:path'
import { getFileById, deleteFileRecord } from '../../utils/database'

export default defineEventHandler((event) => {
  // 读取运行时配置；优先用环境变量兜底（Nuxt runtimeConfig 序列化可能不完整）
  const config = useRuntimeConfig()
  const envUploadDir = process.env.NUXT_UPLOADDIR || process.env.NUXT_UPLOAD_DIR || process.env.UPLOAD_DIR
  const rawDir = envUploadDir || config.uploadDir
  const uploadDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(rawDir)
  // 从路由参数中获取文件 ID
  const fileId = getRouterParam(event, 'id')

  // 校验 ID 是否存在
  if (!fileId) {
    throw createError({
      statusCode: 400,
      statusMessage: '缺少文件 ID'
    })
  }

  // 从 SQLite 数据库查询文件记录
  const record = getFileById(uploadDir, fileId)

  // 未找到记录则 404
  if (!record) {
    throw createError({
      statusCode: 404,
      statusMessage: '文件不存在'
    })
  }

  // 删除磁盘物理文件（若存在）
  const resolvedPath = path.resolve(record.path)
  if (fs.existsSync(resolvedPath)) {
    fs.unlinkSync(resolvedPath)
  }

  // 从 SQLite 数据库中删除记录
  deleteFileRecord(uploadDir, fileId)

  return {
    success: true,
    message: '文件已删除',
    deletedFile: {
      id: record.id,
      originalName: record.originalName
    }
  }
})
