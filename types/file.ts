// 前端 TypeScript 类型定义
// 定义文件相关的数据结构，供组件和 composable 共享

// 文件项 — 对应后端 /api/files 返回的单个文件信息
export interface FileItem {
  id: string                    // 文件唯一 ID
  originalName: string          // 原始文件名
  size: number                  // 文件大小（字节）
  sizeFormatted: string         // 格式化后的大小（如 "1.5 MB"）
  mimeType: string              // MIME 类型（如 application/pdf）
  icon: string                  // 文件图标 emoji
  uploadedAt: string            // 上传时间 ISO 字符串
  uploadedAtFormatted: string   // 格式化后的上传时间
}

// 上传文件接口的响应类型
export interface UploadResponse {
  success: boolean
  message: string
  files: FileItem[]
}

// 文件列表接口的响应类型
export interface FilesListResponse {
  success: boolean
  total: number
  files: FileItem[]
}

// 删除文件接口的响应类型
export interface DeleteResponse {
  success: boolean
  message: string
  deletedFile: {
    id: string
    originalName: string
  }
}
