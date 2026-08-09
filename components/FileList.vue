<template>
  <!-- 文件列表组件：以卡片形式展示文件，支持预览/下载/删除操作，含删除确认弹窗 -->
  <div class="file-list">
    <div v-if="loading" class="loading">
      <div class="spinner"></div>
      <p>加载中...</p>
    </div>

    <div v-else-if="files.length === 0" class="empty-state">
      <div class="empty-icon"><AppIcon name="folder" :size="48" /></div>
      <h3>暂无文件</h3>
      <p>开始上传你的第一个文件到知识库吧</p>
      <NuxtLink to="/upload" class="btn btn-primary">上传文件</NuxtLink>
    </div>

    <div v-else class="files-grid">
      <div
        v-for="file in files"
        :key="file.id"
        class="file-card"
        @click="$emit('preview', file)"
      >
        <div class="file-header">
          <span class="file-icon"><AppIcon :name="getFileIconName(file.mimeType)" :size="20" /></span>
          <div class="file-actions" @click.stop>
            <button
              v-if="isPreviewable(file.mimeType)"
              class="action-btn preview-btn"
              title="预览"
              @click="$emit('preview', file)"
            >
              <AppIcon name="eye" :size="18" />
            </button>
            <button
              class="action-btn download-btn"
              title="下载"
              @click="downloadFile(file.id, file.originalName)"
            >
              <AppIcon name="download" :size="18" />
            </button>
            <button
              class="action-btn delete-btn"
              title="删除"
              @click="confirmDelete(file)"
            >
              <AppIcon name="trash" :size="18" />
            </button>
          </div>
        </div>
        <div class="file-body">
          <h4 class="file-name" :title="file.originalName">{{ file.originalName }}</h4>
          <div class="file-meta">
            <span class="file-date">{{ file.uploadedAtFormatted }}</span>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showDeleteModal" class="modal-overlay" @click.self="showDeleteModal = false">
      <div class="modal">
        <h3>确认删除</h3>
        <p>确定要删除文件 <strong>{{ fileToDelete?.originalName }}</strong> 吗？此操作不可撤销。</p>
        <div class="modal-actions">
          <button class="btn btn-secondary" @click="showDeleteModal = false">取消</button>
          <button class="btn btn-danger" @click="doDelete">删除</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import type { FileItem } from '~/types/file'
import { getFileIconName } from '~/composables/useFileIcon'

// 文件列表数据与加载状态
const props = defineProps<{
  files: FileItem[]
  loading?: boolean
}>()

// 对外事件：预览、删除、下载
const emit = defineEmits<{
  (e: 'preview', file: FileItem): void
  (e: 'delete', fileId: string): void
  (e: 'download', fileId: string, fileName: string): void
}>()

// 是否显示删除确认弹窗
const showDeleteModal = ref(false)
// 待删除的文件对象
const fileToDelete = ref<FileItem | null>(null)

// 判断 MIME 类型是否支持在线预览（图片/PDF/文本类）
function isPreviewable(mimeType: string): boolean {
  return mimeType.startsWith('image/') ||
    mimeType === 'application/pdf' ||
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/javascript' ||
    mimeType === 'application/xml' ||
    mimeType.includes('csv')
}

// 触发下载事件，交由父组件处理实际下载逻辑
function downloadFile(fileId: string, fileName: string) {
  emit('download', fileId, fileName)
}

// 打开删除确认弹窗并记录待删除文件
function confirmDelete(file: FileItem) {
  fileToDelete.value = file
  showDeleteModal.value = true
}

// 确认删除：触发 delete 事件并关闭弹窗
function doDelete() {
  if (fileToDelete.value) {
    emit('delete', fileToDelete.value.id)
    showDeleteModal.value = false
    fileToDelete.value = null
  }
}
</script>

<style scoped>
.file-list {
  width: 100%;
}

.loading {
  text-align: center;
  padding: 48px;
  color: var(--color-text-secondary);
}

.spinner {
  width: 40px;
  height: 40px;
  border: 4px solid var(--color-border);
  border-top-color: var(--color-primary);
  border-radius: 50%;
  margin: 0 auto 16px;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.empty-state {
  text-align: center;
  padding: 64px 32px;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  border: 1px solid var(--color-border-light);
}

.empty-icon {
  font-size: 3.5rem;
  margin-bottom: 16px;
  opacity: 0.5;
}

.empty-state h3 {
  color: var(--color-text);
  margin-bottom: 8px;
  font-weight: 600;
}

.empty-state p {
  color: var(--color-text-secondary);
  margin-bottom: 24px;
}

.btn {
  padding: 12px 24px;
  border: none;
  border-radius: var(--radius-sm);
  font-size: 1rem;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--transition), transform var(--transition), box-shadow var(--transition), filter var(--transition);
  text-decoration: none;
  display: inline-block;
}

.btn-primary {
  background: var(--color-primary);
  color: #fff;
}

.btn-primary:hover {
  background: var(--color-primary-dark);
  transform: translateY(-1px);
  box-shadow: var(--shadow-md);
}

.btn-secondary {
  background: var(--color-surface);
  color: var(--color-text-secondary);
  border: 1px solid var(--color-border);
}

.btn-secondary:hover {
  background: var(--color-border-light);
}

.btn-danger {
  background: var(--color-danger);
  color: #fff;
}

.btn-danger:hover {
  filter: brightness(0.9);
}

.files-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 20px;
}

.file-card {
  background: var(--color-surface);
  border-radius: var(--radius-md);
  padding: 20px;
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  transition: transform var(--transition), box-shadow var(--transition), border-color var(--transition);
  border: 1px solid var(--color-border-light);
}

.file-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
  border-color: var(--color-primary-light);
}

.file-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 12px;
}

.file-icon {
  font-size: 2.5rem;
}

.file-actions {
  display: flex;
  gap: 4px;
  opacity: 0;
  transition: opacity var(--transition);
}

.file-card:hover .file-actions,
.file-card:focus-within .file-actions {
  opacity: 1;
}

/* 触屏设备无 hover，操作按钮始终显示，避免手机上按钮不可见 */
@media (hover: none) {
  .file-actions {
    opacity: 1;
  }
  .action-btn {
    padding: 8px 12px;
  }
}

.action-btn {
  background: transparent;
  border: 1px solid transparent;
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 0;
  color: var(--color-text-secondary);
  transition: background var(--transition), color var(--transition);
}

.action-btn::after {
  font-size: 0.8125rem;
  font-weight: 500;
}

.preview-btn::after {
  content: "预览";
}

.download-btn::after {
  content: "下载";
}

.delete-btn::after {
  content: "删除";
}

.preview-btn:hover {
  background: var(--color-primary-lighter);
  color: var(--color-primary);
}

.download-btn:hover {
  background: var(--color-primary-lighter);
  color: var(--color-primary);
}

.delete-btn:hover {
  background: var(--color-danger);
  color: #fff;
}

.file-body {
  overflow: hidden;
}

.file-name {
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-text);
  margin: 0 0 8px 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-meta {
  display: flex;
  justify-content: space-between;
  color: var(--color-text-secondary);
  font-size: 0.875rem;
}

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.5);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal {
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: 32px;
  max-width: 420px;
  width: 90%;
  box-shadow: var(--shadow-lg);
}

.modal h3 {
  margin: 0 0 16px 0;
  color: var(--color-text);
  font-weight: 600;
}

.modal p {
  color: var(--color-text-secondary);
  margin-bottom: 24px;
  line-height: 1.6;
}

.modal-actions {
  display: flex;
  gap: 12px;
  justify-content: flex-end;
}
</style>
