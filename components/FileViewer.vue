<template>
  <!-- 文件预览组件：支持图片、PDF、文本类文件的在线预览，不支持的类型提示下载 -->
  <div v-if="file" class="file-viewer" @click.self="close">
    <div class="viewer-header">
      <span class="file-icon"><AppIcon :name="getFileIconName(file.mimeType)" :size="20" /></span>
      <span class="file-name">{{ file.originalName }}</span>
      <div class="viewer-actions">
        <button class="action-btn" @click="downloadFile"><AppIcon name="download" :size="16" /> 下载</button>
        <button class="action-btn close-btn" @click="close">✕ 关闭</button>
      </div>
    </div>
    <div class="viewer-content">
      <div v-if="isImage" class="image-preview">
        <img :src="fileUrl" :alt="file.originalName" />
      </div>
      <div v-else-if="isPDF" class="pdf-preview">
        <iframe :src="fileUrl" :title="file.originalName" />
      </div>
      <div v-else-if="isText" class="text-preview">
        <pre>{{ textContent }}</pre>
      </div>
      <div v-else class="unsupported-preview">
        <div class="unsupported-icon"><AppIcon name="file" :size="48" /></div>
        <h3>此文件类型不支持在线预览</h3>
        <p>您可以下载后使用相应的软件打开</p>
        <button class="btn btn-primary" @click="downloadFile">下载文件</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import type { FileItem } from '~/types/file'
import { getFileIconName } from '~/composables/useFileIcon'

// 当前预览的文件对象，为 null 时不显示预览
const props = defineProps<{
  file: FileItem | null
}>()

// 关闭预览事件
const emit = defineEmits<{
  (e: 'close'): void
}>()

// 文本类文件的内容（异步加载）
const textContent = ref('')

// 文件访问 URL
const fileUrl = computed(() => {
  if (!props.file) return ''
  return `/api/files/${props.file.id}`
})

// 是否为图片类型
const isImage = computed(() => {
  return props.file?.mimeType.startsWith('image/') ?? false
})

// 是否为 PDF 类型
const isPDF = computed(() => {
  return props.file?.mimeType === 'application/pdf' ?? false
})

// 是否为文本类（含 json/xml/yaml/csv 等）
const isText = computed(() => {
  const mt = props.file?.mimeType ?? ''
  return mt.startsWith('text/') ||
    mt === 'application/json' ||
    mt === 'application/javascript' ||
    mt === 'application/xml' ||
    mt === 'application/yaml' ||
    mt.includes('javascript') ||
    mt.includes('json') ||
    mt.includes('xml') ||
    mt.includes('yaml') ||
    mt.includes('csv')
})

// 加载文本类文件内容：仅对文本类文件发起请求并保存内容
async function loadTextContent() {
  if (isText.value && props.file) {
    try {
      const res = await fetch(fileUrl.value)
      textContent.value = await res.text()
    } catch {
      textContent.value = '无法加载文件内容'
    }
  }
}

// 关闭预览
function close() {
  emit('close')
}

// 下载文件：动态创建 a 标签触发下载
function downloadFile() {
  if (!props.file) return
  const link = document.createElement('a')
  link.href = fileUrl.value
  link.download = props.file.originalName
  link.click()
}

// 组件挂载时加载文本内容
onMounted(() => {
  loadTextContent()
})
</script>

<style scoped>
.file-viewer {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.8);
  z-index: 1000;
  display: flex;
  flex-direction: column;
}

.viewer-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 24px;
  background: #1f2937;
  color: #fff;
}

.file-icon {
  font-size: 1.5rem;
}

.file-name {
  flex: 1;
  font-size: 1rem;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.viewer-actions {
  display: flex;
  gap: 8px;
}

.action-btn {
  background: rgba(255, 255, 255, 0.1);
  border: none;
  color: #fff;
  padding: 8px 16px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.875rem;
  transition: background 0.2s;
}

.action-btn:hover {
  background: rgba(255, 255, 255, 0.2);
}

.close-btn:hover {
  background: #dc2626;
}

.viewer-content {
  flex: 1;
  overflow: auto;
  background: #0f172a;
}

.image-preview {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 100%;
  padding: 24px;
}

.image-preview img {
  max-width: 100%;
  max-height: calc(100vh - 100px);
  object-fit: contain;
}

.pdf-preview {
  width: 100%;
  height: 100%;
}

.pdf-preview iframe {
  width: 100%;
  height: 100%;
  border: none;
}

.text-preview {
  padding: 24px;
  color: #e2e8f0;
  max-width: 1200px;
  margin: 0 auto;
}

.text-preview pre {
  white-space: pre-wrap;
  word-wrap: break-word;
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  font-size: 0.875rem;
  line-height: 1.6;
}

.unsupported-preview {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 100%;
  color: #e2e8f0;
  text-align: center;
  padding: 24px;
}

.unsupported-icon {
  font-size: 4rem;
  margin-bottom: 16px;
}

.unsupported-preview h3 {
  margin-bottom: 8px;
}

.unsupported-preview p {
  color: #94a3b8;
  margin-bottom: 24px;
}

.btn {
  padding: 12px 24px;
  border: none;
  border-radius: 8px;
  font-size: 1rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-primary {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
}

.btn-primary:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(102, 126, 234, 0.4);
}
</style>
