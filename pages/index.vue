<template>
  <div class="home-page">
    <div class="page-header">
      <div class="stats">
        <div class="stat-item">
          <span class="stat-value">{{ files.length }}</span>
          <span class="stat-label">文件总数</span>
        </div>
      </div>
    </div>

    <div class="search-bar">
      <input
        v-model="searchQuery"
        type="text"
        placeholder="🔍 搜索文件..."
        class="search-input"
      />
    </div>

    <FileList
      :files="filteredFiles"
      :loading="loading"
      @preview="showPreview"
      @delete="handleDelete"
      @download="handleDownload"
    />

    <FileViewer
      :file="previewFile"
      @close="closePreview"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import type { FileItem } from '~/types/file'

const { files, loading, fetchFiles, deleteFile } = useFiles()

const searchQuery = ref('')
const previewFile = ref<FileItem | null>(null)

const filteredFiles = computed(() => {
  if (!searchQuery.value) return files.value
  const query = searchQuery.value.toLowerCase()
  return files.value.filter(file =>
    file.originalName.toLowerCase().includes(query) ||
    file.mimeType.toLowerCase().includes(query)
  )
})

function showPreview(file: FileItem) {
  const mt = file.mimeType
  const isTextLike = mt.startsWith('text/') ||
    mt === 'application/json' ||
    mt === 'application/javascript' ||
    mt === 'application/xml' ||
    mt.includes('csv')
  if (mt.startsWith('image/') ||
      mt === 'application/pdf' ||
      isTextLike) {
    previewFile.value = file
  } else {
    handleDownload(file.id, file.originalName)
  }
}

function closePreview() {
  previewFile.value = null
}

async function handleDelete(fileId: string) {
  const success = await deleteFile(fileId)
  if (success) {
    alert('文件删除成功')
  }
}

function handleDownload(fileId: string, fileName: string) {
  const link = document.createElement('a')
  link.href = `/api/files/${fileId}`
  link.download = fileName
  link.click()
}

onMounted(() => {
  fetchFiles()
})
</script>

<style scoped>
.home-page {
  padding: 0;
}

.page-header {
  display: flex;
  justify-content: flex-start;
  margin-bottom: 20px;
}

.stats {
  display: flex;
  gap: 16px;
}

.stat-item {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 12px;
  padding: 14px 22px;
  background: var(--color-primary-lighter);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  transition: transform var(--transition), box-shadow var(--transition);
}

.stat-item:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}

.stat-item::before {
  content: "📁";
  font-size: 1.5rem;
  line-height: 1;
}

.stat-value {
  font-size: 1.5rem;
  font-weight: 700;
  color: var(--color-primary);
  line-height: 1;
}

.stat-label {
  font-size: 0.875rem;
  color: var(--color-primary);
  opacity: 0.85;
}

.search-bar {
  margin-bottom: 24px;
}

.search-input {
  width: 100%;
  padding: 14px 20px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  font-size: 1rem;
  color: var(--color-text);
  background: var(--color-surface);
  transition: border-color var(--transition), box-shadow var(--transition);
}

.search-input:focus {
  outline: none;
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-lighter);
}

.search-input::placeholder {
  color: var(--color-text-muted);
}
</style>
