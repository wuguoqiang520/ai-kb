<template>
  <!-- 文件上传组件：支持点击选择和拖拽上传，可多文件选择并显示待上传列表 -->
  <div class="file-upload">
    <div
      class="upload-area"
      :class="{ dragging: isDragging }"
      @dragenter.prevent="onDragEnter"
      @dragleave.prevent="onDragLeave"
      @dragover.prevent="onDragOver"
      @drop.prevent="onDrop"
      @click="triggerFileInput"
    >
      <div class="upload-icon"><AppIcon name="upload" :size="48" /></div>
      <p class="upload-title">点击或拖拽文件到此处上传</p>
      <p class="upload-subtitle">支持上传多个文件，单个文件最大 {{ maxFileSizeDisplay }}</p>
      
      <input
        ref="fileInputRef"
        type="file"
        multiple
        :accept="acceptedTypes"
        class="hidden-input"
        @change="onFileSelect"
      />
    </div>

    <div v-if="selectedFiles.length > 0" class="selected-files">
      <h3>待上传文件 ({{ selectedFiles.length }})</h3>
      <ul class="file-list">
        <li v-for="(file, index) in selectedFiles" :key="index" class="file-item">
          <span class="file-icon"><AppIcon :name="getFileIcon(file.type)" :size="20" /></span>
          <span class="file-name">{{ file.name }}</span>
          <button class="remove-btn" @click.stop="removeFile(index)">✕</button>
        </li>
      </ul>
      
      <div class="upload-actions">
        <button class="btn btn-secondary" @click="clearFiles">清空</button>
        <button class="btn btn-primary" :disabled="uploading" @click="upload">
          {{ uploading ? '上传中...' : `上传 ${selectedFiles.length} 个文件` }}
        </button>
      </div>
    </div>

    <div v-if="message" class="message" :class="messageType">
      {{ message }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'

// 最大文件大小（字节），可通过 prop 覆盖
const props = defineProps<{
  maxSize?: number
}>()

// 上传成功事件，向父组件传递已上传的文件数组
const emit = defineEmits<{
  (e: 'upload-success', files: File[]): void
}>()

const config = useRuntimeConfig()
// 隐藏的 file input 引用
const fileInputRef = ref<HTMLInputElement | null>(null)
// 是否处于拖拽悬停状态
const isDragging = ref(false)
// 待上传文件列表
const selectedFiles = ref<File[]>([])
// 上传中状态
const uploading = ref(false)
// 提示消息内容
const message = ref('')
// 提示消息类型（成功/失败）
const messageType = ref<'success' | 'error'>('success')

// 最大文件大小，优先取 prop，否则取运行时配置
const maxFileSize = computed(() => props.maxSize || config.public.maxFileSize)
// 以 MB 形式展示的最大文件大小
const maxFileSizeDisplay = computed(() => `${maxFileSize.value / 1024 / 1024}MB`)

// 允许上传的文件扩展名白名单
const acceptedTypes = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.json,.csv,.png,.jpg,.jpeg,.gif,.svg,.webp,.html,.css,.js,.ts,.py,.java,.zip,.rar'

// 根据 MIME 类型返回对应的图标 name（配合 AppIcon 组件渲染）
function getFileIcon(mimeType: string): string {
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType.includes('pdf')) return 'file'
  if (mimeType.includes('word') || mimeType.includes('document')) return 'fileTextBasic'
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel')) return 'table'
  if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) return 'presentation'
  if (mimeType.includes('text')) return 'fileText'
  if (mimeType.includes('zip') || mimeType.includes('compressed')) return 'archive'
  if (mimeType.includes('video')) return 'video'
  if (mimeType.includes('audio')) return 'music'
  if (mimeType.includes('json')) return 'code'
  return 'paperclip'
}

// 触发隐藏 input 的点击，打开文件选择对话框
function triggerFileInput() {
  fileInputRef.value?.click()
}

// 文件选择框 change 事件处理：取出所选文件并清空 input 值以便重复选择
function onFileSelect(event: Event) {
  const target = event.target as HTMLInputElement
  if (target.files) {
    addFiles(Array.from(target.files))
    target.value = ''
  }
}

// 拖拽进入：标记为拖拽中状态
function onDragEnter() {
  isDragging.value = true
}

// 拖拽离开：取消拖拽中状态
function onDragLeave() {
  isDragging.value = false
}

// 拖拽悬停：保持拖拽中状态
function onDragOver() {
  isDragging.value = true
}

// 拖拽放下：取出拖入的文件并加入待上传列表
function onDrop(event: DragEvent) {
  isDragging.value = false
  if (event.dataTransfer?.files) {
    addFiles(Array.from(event.dataTransfer.files))
  }
}

// 批量添加文件：校验文件大小，超限文件会触发错误提示
function addFiles(newFiles: File[]) {
  message.value = ''
  const validFiles = newFiles.filter(file => {
    if (file.size > maxFileSize.value) {
      message.value = `文件 ${file.name} 超过最大限制 ${maxFileSizeDisplay.value}`
      messageType.value = 'error'
      return false
    }
    return true
  })
  selectedFiles.value.push(...validFiles)
}

// 从待上传列表中移除指定索引的文件
function removeFile(index: number) {
  selectedFiles.value.splice(index, 1)
}

// 清空待上传文件列表和提示消息
function clearFiles() {
  selectedFiles.value = []
  message.value = ''
}

// 执行上传：构造 FormData 并请求 /api/upload，成功后触发事件并清空列表
async function upload() {
  if (selectedFiles.value.length === 0) return

  uploading.value = true
  message.value = ''

  try {
    const formData = new FormData()
    selectedFiles.value.forEach(file => {
      formData.append('files', file)
    })

    const response = await $fetch<{ success: boolean; message: string }>('/api/upload', {
      method: 'POST',
      body: formData
    })

    if (response.success) {
      message.value = response.message
      messageType.value = 'success'
      emit('upload-success', selectedFiles.value)
      selectedFiles.value = []
    } else {
      message.value = response.message || '上传失败'
      messageType.value = 'error'
    }
  } catch (e: any) {
    message.value = e.statusMessage || e.message || '上传失败'
    messageType.value = 'error'
  } finally {
    uploading.value = false
  }
}
</script>

<style scoped>
.file-upload {
  width: 100%;
}

.upload-area {
  border: 1.5px dashed var(--color-border);
  border-radius: var(--radius-md);
  padding: 48px 32px;
  text-align: center;
  cursor: pointer;
  transition: border-color var(--transition), background var(--transition), box-shadow var(--transition);
  background: var(--color-surface);
}

.upload-area:hover {
  border-color: var(--color-primary);
  background: var(--color-primary-lighter);
}

.upload-area.dragging {
  border-color: var(--color-primary);
  border-width: 2px;
  background: var(--color-primary-lighter);
  box-shadow: var(--shadow-md);
}

.upload-icon {
  font-size: 3rem;
  margin-bottom: 16px;
}

.upload-title {
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--color-text);
  margin-bottom: 8px;
}

.upload-subtitle {
  color: var(--color-text-secondary);
  font-size: 0.875rem;
}

.hidden-input {
  display: none;
}

.selected-files {
  margin-top: 24px;
  background: var(--color-surface);
  border-radius: var(--radius-md);
  padding: 20px;
  box-shadow: var(--shadow-sm);
  border: 1px solid var(--color-border-light);
}

.selected-files h3 {
  margin-bottom: 16px;
  color: var(--color-text);
}

.file-list {
  list-style: none;
  padding: 0;
  margin: 0;
}

.file-item {
  display: flex;
  align-items: center;
  padding: 12px;
  border-radius: var(--radius-sm);
  background: var(--color-bg);
  margin-bottom: 8px;
  transition: background var(--transition);
}

.file-item:hover {
  background: var(--color-primary-lighter);
}

.file-icon {
  font-size: 1.25rem;
  margin-right: 12px;
}

.file-name {
  flex: 1;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-right: 12px;
}

.remove-btn {
  background: transparent;
  border: none;
  color: var(--color-text-muted);
  font-size: 1rem;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  transition: background var(--transition), color var(--transition);
}

.remove-btn:hover {
  background: #fee4e2;
  color: var(--color-danger);
}

.upload-actions {
  display: flex;
  gap: 12px;
  margin-top: 20px;
  justify-content: flex-end;
}

.btn {
  padding: 12px 24px;
  border: none;
  border-radius: var(--radius-sm);
  font-size: 1rem;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--transition), box-shadow var(--transition), transform var(--transition);
}

.btn-primary {
  background: var(--color-primary);
  color: #fff;
}

.btn-primary:hover:not(:disabled) {
  background: var(--color-primary-dark);
  box-shadow: 0 4px 12px rgba(79, 70, 229, 0.25);
}

.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-secondary {
  background: var(--color-bg);
  color: var(--color-text);
  border: 1px solid var(--color-border);
}

.btn-secondary:hover {
  background: var(--color-border-light);
}

.message {
  margin-top: 16px;
  padding: 12px 16px;
  border-radius: var(--radius-sm);
  font-weight: 500;
}

.message.success {
  background: #ecfdf3;
  color: var(--color-success);
  border: 1px solid #abefc6;
}

.message.error {
  background: #fef3f2;
  color: var(--color-danger);
  border: 1px solid #fecdca;
}
</style>
