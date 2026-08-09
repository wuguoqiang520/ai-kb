<template>
  <!-- RAG 管理组件：展示索引状态统计、文件选择建索引、已索引文档列表与移除操作 -->
  <div class="rag-management">
    <div class="status-section">
      <div class="status-card">
        <div class="stat-item">
          <span class="stat-icon"><AppIcon name="book" :size="24" /></span>
          <div class="stat-info">
            <span class="stat-value">{{ status?.stats?.totalDocs || 0 }}</span>
            <span class="stat-label">已索引文档</span>
          </div>
        </div>
        <div class="stat-item">
          <span class="stat-icon"><AppIcon name="file" :size="24" /></span>
          <div class="stat-info">
            <span class="stat-value">{{ status?.stats?.totalChunks || 0 }}</span>
            <span class="stat-label">文本块数量</span>
          </div>
        </div>
        <div class="stat-item">
          <span class="stat-icon"><AppIcon name="robot" :size="24" /></span>
          <div class="stat-info">
            <span class="stat-value">{{ llmStatus }}</span>
            <span class="stat-label">AI 状态</span>
          </div>
        </div>
      </div>
    </div>

    <div class="index-section" v-if="availableFiles.length > 0">
      <div class="section-header">
        <h3><AppIcon name="index" :size="18" /> 建立索引</h3>
        <span class="section-desc">选择文件添加到 AI 知识库</span>
      </div>
      
      <div class="file-selector">
        <div
          v-for="file in availableFiles"
          :key="file.id"
          class="file-checkbox"
          :class="{ indexed: isIndexed(file.id) }"
          @click="toggleFile(file.id)"
        >
          <input type="checkbox" :checked="selectedFiles.includes(file.id)" readonly />
          <span class="file-icon"><AppIcon :name="getFileIconName(file.mimeType)" :size="20" /></span>
          <span class="file-name">{{ file.originalName }}</span>
          <span v-if="isIndexed(file.id)" class="indexed-tag">已索引</span>
        </div>
      </div>

      <div class="action-bar">
        <span class="selected-count">已选择 {{ selectedCount }} 个文件</span>
        <button
          class="btn btn-primary"
          :disabled="selectedCount === 0 || indexing"
          @click="doIndex"
        >
          {{ indexing ? '索引中...' : '建立索引' }}
        </button>
      </div>
    </div>

    <div class="indexed-section" v-if="indexedDocs.length > 0">
      <div class="section-header">
        <h3><AppIcon name="book" :size="18" /> 已索引文档</h3>
      </div>
      
      <div class="indexed-list">
        <div v-for="doc in indexedDocs" :key="doc.docId" class="indexed-item">
          <span class="file-icon"><AppIcon name="file" :size="20" /></span>
          <div class="doc-info">
            <span class="doc-name">{{ doc.fileName }}</span>
            <span class="doc-meta">{{ doc.chunksCount }} 个文本块 · {{ formatDate(doc.indexedAt) }}</span>
          </div>
          <button class="remove-btn" @click="removeIndex(doc.docId)">
            移除
          </button>
        </div>
      </div>
    </div>

    <div v-if="availableFiles.length === 0 && indexedDocs.length === 0" class="empty-state">
      <div class="empty-icon"><AppIcon name="fileText" :size="48" /></div>
      <h3>还没有文件</h3>
      <p>先上传一些文件，然后建立 AI 索引</p>
      <NuxtLink to="/upload" class="btn btn-primary"><AppIcon name="upload" :size="16" /> 去上传文件</NuxtLink>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { FileItem } from '~/types/file'
import type { RAGStatus } from '~/composables/useRAG'
import { getFileIconName } from '~/composables/useFileIcon'

// 文件列表、RAG 状态、加载状态由父组件传入
const props = defineProps<{
  files: FileItem[]
  status: RAGStatus | null
  loading?: boolean
}>()

// 建立索引、移除索引事件
const emit = defineEmits<{
  (e: 'index', fileIds: string[]): void
  (e: 'remove', docId: string): void
}>()

// 当前选中待建立索引的文件 ID 列表
const selectedFiles = ref<string[]>([])
// 索引进行中状态
const indexing = ref(false)

// 已索引文档列表（从状态中取，缺省为空数组）
const indexedDocs = computed(() => props.status?.indexedDocs || [])

// 已索引文档 ID 集合，用于快速判断某文件是否已索引
const indexedIds = computed(() => new Set(indexedDocs.value.map(d => d.docId)))

// 可选建立索引的文件列表
const availableFiles = computed(() => props.files)

// 已选中文件数量
const selectedCount = computed(() => selectedFiles.value.length)

// LLM 状态文案：未获取时显示加载中，否则按是否配置显示
const llmStatus = computed(() => {
  if (!props.status) return '加载中'
  return props.status.llmConfig.configured ? '已配置' : '模拟模式'
})

// 判断指定文件是否已建立索引
function isIndexed(fileId: string): boolean {
  return indexedIds.value.has(fileId)
}

// 切换文件选中状态：已选则取消，未选则加入
function toggleFile(fileId: string) {
  const idx = selectedFiles.value.indexOf(fileId)
  if (idx > -1) {
    selectedFiles.value.splice(idx, 1)
  } else {
    selectedFiles.value.push(fileId)
  }
}

// 执行建立索引：触发 index 事件并清空选择
async function doIndex() {
  if (selectedCount.value === 0) return

  indexing.value = true
  try {
    emit('index', selectedFiles.value)
    selectedFiles.value = []
  } finally {
    indexing.value = false
  }
}

// 移除指定文档的索引：触发 remove 事件交由父组件处理
function removeIndex(docId: string) {
  emit('remove', docId)
}

// 将 ISO 时间字符串格式化为中文本地时间
function formatDate(isoString: string): string {
  return new Date(isoString).toLocaleString('zh-CN')
}
</script>

<style scoped>
.rag-management {
  padding: 0;
}

.status-section {
  margin-bottom: 32px;
}

.status-card {
  display: flex;
  gap: 16px;
  background: var(--color-surface);
  padding: 24px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border-light);
  box-shadow: var(--shadow-sm);
}

.stat-item {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  padding: 12px 16px;
  background: var(--color-primary-lighter);
  border-radius: var(--radius-md);
}

.stat-icon {
  font-size: 1.75rem;
}

.stat-info {
  display: flex;
  flex-direction: column;
}

.stat-value {
  font-size: 1.5rem;
  font-weight: 700;
  color: var(--color-primary);
  line-height: 1.2;
}

.stat-label {
  font-size: 0.8125rem;
  color: var(--color-text-secondary);
}

.section-header {
  margin-bottom: 16px;
}

.section-header h3 {
  color: var(--color-text);
  margin: 0 0 4px 0;
}

.section-desc {
  color: var(--color-text-secondary);
  font-size: 0.875rem;
}

.file-selector {
  background: var(--color-surface);
  border-radius: var(--radius-md);
  padding: 12px;
  margin-bottom: 16px;
  border: 1px solid var(--color-border-light);
  box-shadow: var(--shadow-sm);
  max-height: 300px;
  overflow-y: auto;
}

.file-checkbox {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background var(--transition);
  margin-bottom: 4px;
}

.file-checkbox:hover {
  background: var(--color-primary-lighter);
}

.file-checkbox.indexed {
  opacity: 0.6;
}

.file-checkbox input[type="checkbox"] {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.file-icon {
  font-size: 1.25rem;
}

.file-name {
  flex: 1;
  color: var(--color-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.indexed-tag {
  background: rgba(16, 185, 129, 0.1);
  color: var(--color-success);
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  font-size: 0.75rem;
  font-weight: 500;
}

.action-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
}

.selected-count {
  color: var(--color-text-secondary);
  font-size: 0.875rem;
}

.btn {
  padding: 10px 20px;
  border: none;
  border-radius: var(--radius-sm);
  font-size: 0.9375rem;
  font-weight: 500;
  cursor: pointer;
  transition: all var(--transition);
  text-decoration: none;
  display: inline-block;
}

.btn-primary {
  background: var(--color-primary);
  color: white;
}

.btn-primary:hover:not(:disabled) {
  background: var(--color-primary-dark);
  transform: translateY(-1px);
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.indexed-list {
  background: var(--color-surface);
  border-radius: var(--radius-md);
  padding: 12px;
  border: 1px solid var(--color-border-light);
  box-shadow: var(--shadow-sm);
}

.indexed-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: var(--radius-sm);
  transition: background var(--transition);
}

.indexed-item:hover {
  background: var(--color-border-light);
}

.doc-info {
  flex: 1;
  overflow: hidden;
}

.doc-name {
  display: block;
  color: var(--color-text);
  font-weight: 500;
}

.doc-meta {
  font-size: 0.75rem;
  color: var(--color-text-secondary);
}

.remove-btn {
  background: transparent;
  border: 1px solid var(--color-border);
  color: var(--color-danger);
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 0.8125rem;
  transition: all var(--transition);
}

.remove-btn:hover {
  background: rgba(239, 68, 68, 0.08);
  border-color: var(--color-danger);
}

.empty-state {
  text-align: center;
  padding: 48px 24px;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border-light);
  box-shadow: var(--shadow-sm);
}

.empty-icon {
  font-size: 3rem;
  margin-bottom: 16px;
  opacity: 0.6;
}

.empty-state h3 {
  color: var(--color-text);
  margin-bottom: 8px;
}

.empty-state p {
  color: var(--color-text-secondary);
  margin-bottom: 24px;
}

@media (max-width: 640px) {
  .status-card {
    flex-direction: column;
    gap: 16px;
  }
}
</style>
