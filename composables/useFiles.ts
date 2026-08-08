import { ref } from 'vue'
import type { FileItem, FilesListResponse, DeleteResponse } from '~/types/file'

// 文件列表数据（模块级共享状态，跨组件复用）
const files = ref<FileItem[]>([])
// 加载状态标识
const loading = ref(false)
// 错误信息（null 表示无错误）
const error = ref<string | null>(null)

export function useFiles() {
  // 获取文件列表：请求 /api/files 接口并更新本地状态
  async function fetchFiles() {
    loading.value = true
    error.value = null
    try {
      const response = await $fetch<FilesListResponse>('/api/files')
      if (response.success) {
        files.value = response.files
      }
    } catch (e: any) {
      error.value = e.message || '获取文件列表失败'
    } finally {
      loading.value = false
    }
  }

  // 上传文件：将 FileList 通过 FormData 批量上传到 /api/upload，成功后刷新列表
  async function uploadFiles(fileList: FileList): Promise<boolean> {
    loading.value = true
    error.value = null
    try {
      const formData = new FormData()
      Array.from(fileList).forEach(file => {
        formData.append('files', file)
      })

      const response = await $fetch<{ success: boolean; message: string }>('/api/upload', {
        method: 'POST',
        body: formData
      })

      if (response.success) {
        await fetchFiles()
        return true
      }
      error.value = response.message || '上传失败'
      return false
    } catch (e: any) {
      error.value = e.statusMessage || e.message || '上传失败'
      return false
    } finally {
      loading.value = false
    }
  }

  // 删除文件：根据文件 ID 调用 DELETE 接口，成功后从本地列表中移除
  async function deleteFile(fileId: string): Promise<boolean> {
    try {
      const response = await $fetch<DeleteResponse>(`/api/files/${fileId}`, {
        method: 'DELETE'
      })

      if (response.success) {
        files.value = files.value.filter(f => f.id !== fileId)
        return true
      }
      return false
    } catch (e: any) {
      error.value = e.statusMessage || e.message || '删除失败'
      return false
    }
  }

  // 拼接文件下载/访问 URL
  function getFileUrl(fileId: string): string {
    return `/api/files/${fileId}`
  }

  // 判断给定 MIME 类型是否支持在线预览（图片/PDF/文本类）
  function isPreviewable(mimeType: string): boolean {
    return mimeType.startsWith('image/') ||
      mimeType === 'application/pdf' ||
      mimeType.startsWith('text/') ||
      mimeType === 'application/json' ||
      mimeType === 'application/javascript' ||
      mimeType === 'application/xml' ||
      mimeType.includes('csv')
  }

  return {
    files,
    loading,
    error,
    fetchFiles,
    uploadFiles,
    deleteFile,
    getFileUrl,
    isPreviewable
  }
}
