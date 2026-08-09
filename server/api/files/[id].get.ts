/**
 * 文件下载/预览接口
 * 接口路径: GET /api/files/:id
 * 功能说明:
 *   - 根据文件 ID 从 SQLite 数据库查询文件记录
 *   - 以流（Stream）方式返回文件内容，支持在线预览（inline）
 *   - 设置 Content-Type、Content-Disposition、Content-Length 响应头
 */
import { defineEventHandler, getRouterParam, createError, sendStream } from 'h3'
import fs from 'node:fs'
import path from 'node:path'
import { getFileById } from '../../utils/database'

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

  // 记录不存在则 404
  if (!record) {
    throw createError({
      statusCode: 404,
      statusMessage: '文件不存在'
    })
  }

  // 解析文件绝对路径
  const resolvedPath = path.resolve(record.path)

  // 校验磁盘文件是否真实存在
  if (!fs.existsSync(resolvedPath)) {
    throw createError({
      statusCode: 404,
      statusMessage: '文件已损坏或被删除'
    })
  }

  // 获取文件大小并创建可读流
  const fileSize = fs.statSync(resolvedPath).size
  const stream = fs.createReadStream(resolvedPath)

  // 流读取异常时直接结束响应，避免悬挂连接
  stream.on('error', () => {
    event.node.res.end()
  })

  // 设置响应头：MIME 类型、文件名（inline 表示浏览器内联预览）、文件大小
  event.node.res.setHeader('Content-Type', record.mimeType)
  event.node.res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(record.originalName)}`)
  event.node.res.setHeader('Content-Length', fileSize)

  // 以流方式输出文件内容
  return sendStream(event, stream)
})
