/**
 * 文件工具函数模块
 *
 * 提供文件操作相关的底层工具函数，包括：
 * - 唯一文件 ID 生成
 * - 文件扩展名提取
 * - 文件大小人性化格式化
 * - 根据 MIME 类型匹配文件图标
 * - 上传目录初始化
 *
 * 注意：文件记录的读写已迁移至 database.ts（SQLite）
 * 本模块仅保留无状态的纯工具函数
 */
import fs from 'node:fs'
import path from 'node:path'

/**
 * 文件记录接口
 * 描述一个已上传文件的元数据信息
 * 与 database.ts 中的 files 表结构对应
 */
export interface FileRecord {
  id: string              // 文件唯一标识
  name: string            // 存储到磁盘上的文件名
  originalName: string    // 用户上传时的原始文件名
  size: number            // 文件大小（字节）
  mimeType: string        // 文件 MIME 类型
  uploadedAt: string      // 上传时间（ISO 字符串）
  path: string            // 文件在磁盘上的绝对路径
}

/**
 * 确保上传目录存在，不存在则递归创建
 * @param baseDir 上传目录的绝对路径
 */
export function ensureUploadDir(baseDir: string): void {
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true }) // 递归创建多级目录
  }
}

/**
 * 生成唯一的文件 ID
 * 使用「时间戳 + 随机字符串」组合，保证唯一性
 * @returns 形如 "1691234567890-abc1234" 的 ID 字符串
 */
export function generateFileId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
}

/**
 * 从文件名中提取扩展名（不含点号）
 * @param filename 文件名
 * @returns 小写扩展名字符串，无扩展名时返回空字符串
 */
export function getFileExtension(filename: string): string {
  const ext = path.extname(filename) // path.extname 返回带点号的扩展名
  return ext ? ext.slice(1) : ''     // 去掉点号前缀
}

/**
 * 将字节数格式化为人类可读的文件大小字符串
 * 例如：1024 -> "1 KB"，1536 -> "1.5 KB"
 * @param bytes 文件字节数
 * @returns 格式化后的大小字符串（含单位）
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B' // 非法或零值直接返回
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB'] // 支持的单位层级
  // 根据字节大小计算所处单位层级，限制不超过最大单位
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(k)),
    sizes.length - 1
  )
  const value = bytes / Math.pow(k, i) // 换算到对应单位
  // 整数或 B 级别保留 0 位小数，否则保留 2 位
  return `${value.toFixed(value >= 10 || i === 0 ? 0 : 2)} ${sizes[i]}`
}

/**
 * 根据 MIME 类型返回对应的 emoji 图标
 * 用于前端文件列表的视觉展示
 * @param mimeType 文件 MIME 类型字符串
 * @returns 对应的 emoji 图标字符
 */
export function getFileIcon(mimeType: string): string {
  if (mimeType.startsWith('image/')) return '🖼️'                                    // 图片
  if (mimeType.includes('pdf')) return '📄'                                          // PDF
  if (mimeType.includes('word') || mimeType.includes('document')) return '📝'        // Word 文档
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel')) return '📊'    // 表格
  if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) return '📑' // 演示文稿
  if (mimeType.includes('text')) return '📋'                                         // 文本
  if (mimeType.includes('zip') || mimeType.includes('compressed')) return '🗜️'      // 压缩包
  if (mimeType.includes('video')) return '🎬'                                        // 视频
  if (mimeType.includes('audio')) return '🎵'                                        // 音频
  if (mimeType.includes('json')) return '📦'                                         // JSON
  return '📎'                                                                        // 默认图标
}
