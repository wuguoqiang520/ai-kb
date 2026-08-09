/**
 * 文件上传接口
 * 接口路径: POST /api/upload
 * Content-Type: multipart/form-data
 * 功能说明:
 *   - 接收前端上传的一个或多个文件
 *   - 校验文件大小是否超过限制
 *   - 将文件保存到配置的上传目录（uploads/）
 *   - 将文件元信息写入 SQLite 数据库（knowledge.db）
 *   - 返回上传成功的文件信息列表
 */
import { defineEventHandler, readMultipartFormData, createError } from 'h3'
import fs from 'node:fs'
import path from 'node:path'
import { ensureUploadDir, generateFileId, getFileExtension, type FileRecord } from '../utils/fileUtils'
import { insertFile } from '../utils/database'

export default defineEventHandler(async (event) => {
  // 读取运行时配置；优先用环境变量兜底（Nuxt runtimeConfig 序列化可能不完整）
  const config = useRuntimeConfig()
  const envUploadDir = process.env.NUXT_UPLOADDIR || process.env.NUXT_UPLOAD_DIR || process.env.UPLOAD_DIR
  const rawDir = envUploadDir || config.uploadDir
  const uploadDir = path.isAbsolute(rawDir) ? rawDir : path.resolve(rawDir)
  const maxFileSize = config.public.maxFileSize

  // 确保上传目录存在（不存在则创建）
  ensureUploadDir(uploadDir)

  try {
    // 解析 multipart/form-data 格式的请求体
    const formData = await readMultipartFormData(event)

    // 校验是否携带文件
    if (!formData || formData.length === 0) {
      throw createError({
        statusCode: 400,
        statusMessage: '没有文件被上传'
      })
    }

    // 收集本次上传的所有文件记录
    const uploadedFiles: FileRecord[] = []

    // 遍历处理每一个上传的文件
    for (const file of formData) {
      // 校验单个文件大小是否超出限制
      if (file.size > maxFileSize) {
        throw createError({
          statusCode: 413,
          statusMessage: `文件 ${file.filename} 超过最大限制 (${maxFileSize / 1024 / 1024}MB)`
        })
      }

      // 生成唯一文件 ID、获取扩展名、拼接最终存储文件名与路径
      const fileId = generateFileId()
      const ext = getFileExtension(file.filename || 'unknown')
      const storedName = `${fileId}${ext ? '.' + ext : ''}`
      const filePath = path.join(uploadDir, storedName)

      // 将文件二进制数据写入磁盘
      fs.writeFileSync(filePath, file.data)

      // 读取磁盘上文件的真实大小（避免使用前端传入的不准确 size）
      const actualSize = fs.statSync(filePath).size

      // 构造一条文件记录
      const record: FileRecord = {
        id: fileId,
        name: storedName,
        originalName: file.filename || 'unknown',
        size: actualSize,
        mimeType: file.type || 'application/octet-stream',
        uploadedAt: new Date().toISOString(),
        path: filePath
      }

      // 写入 SQLite 数据库
      insertFile(uploadDir, record)

      // 累加到本次上传结果中
      uploadedFiles.push(record)
    }

    // 返回上传结果
    return {
      success: true,
      message: `成功上传 ${uploadedFiles.length} 个文件`,
      files: uploadedFiles
    }
  } catch (error: any) {
    // 若是已构造的 H3 错误（带 statusCode），直接抛出
    if (error.statusCode) {
      throw error
    }
    // 其他未知错误统一包装为 500
    throw createError({
      statusCode: 500,
      statusMessage: `上传失败: ${error.message}`
    })
  }
})
