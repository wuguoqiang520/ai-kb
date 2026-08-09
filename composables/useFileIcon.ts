// 文件图标映射：根据 MIME 类型返回 AppIcon 组件的图标 name
// 统一前端文件图标，避免直接使用后端返回的 emoji

export function getFileIconName(mimeType: string): string {
  if (mimeType?.startsWith('image/')) return 'image'
  if (mimeType?.includes('pdf')) return 'file'
  if (mimeType?.includes('word') || mimeType?.includes('document')) return 'fileTextBasic'
  if (mimeType?.includes('spreadsheet') || mimeType?.includes('excel')) return 'table'
  if (mimeType?.includes('presentation') || mimeType?.includes('powerpoint')) return 'presentation'
  if (mimeType?.includes('text')) return 'fileText'
  if (mimeType?.includes('zip') || mimeType?.includes('compressed')) return 'archive'
  if (mimeType?.includes('video')) return 'video'
  if (mimeType?.includes('audio')) return 'music'
  if (mimeType?.includes('json')) return 'code'
  return 'paperclip'
}

export function useFileIcon() {
  return { getFileIconName }
}