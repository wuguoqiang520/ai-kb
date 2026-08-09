<template>
  <!-- 上传页：包含文件上传组件与最近上传文件列表展示 -->
  <div class="upload-page">
    <div class="page-header">
      <h1><AppIcon name="upload" :size="24" /> 上传文件</h1>
      <p class="subtitle">将文件上传到你的知识库中</p>
    </div>

    <div class="upload-section">
      <FileUpload @upload-success="handleUploadSuccess" />
    </div>

    <div class="recent-uploads">
      <div class="section-header">
        <h2>最近上传的文件</h2>
        <NuxtLink to="/" class="view-all">查看全部 →</NuxtLink>
      </div>
      
      <div v-if="recentFiles.length === 0" class="no-files">
        <p>还没有上传任何文件</p>
      </div>
      
      <div v-else class="recent-list">
        <div v-for="file in recentFiles" :key="file.id" class="recent-item">
          <span class="file-icon"><AppIcon :name="getFileIconName(file.mimeType)" :size="20" /></span>
          <div class="file-info">
            <span class="file-name">{{ file.originalName }}</span>
            <span class="file-meta">
              {{ file.uploadedAtFormatted }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { getFileIconName } from '~/composables/useFileIcon'

// 从 useFiles 组合式函数获取文件列表与拉取方法
const { files, fetchFiles } = useFiles()

// 最近上传的文件（取前 5 条）
const recentFiles = computed(() => files.value.slice(0, 5))

// 上传成功回调：重新拉取文件列表以展示最新数据
async function handleUploadSuccess() {
  await fetchFiles()
}

// 页面挂载时拉取文件列表
onMounted(() => {
  fetchFiles()
})
</script>

<style scoped>
.upload-page {
  max-width: 800px;
}

.page-header {
  margin-bottom: 32px;
}

.page-header h1 {
  font-size: 1.875rem;
  color: var(--color-text);
  margin: 0 0 8px 0;
}

.subtitle {
  color: var(--color-text-secondary);
  margin: 0;
}

.upload-section {
  margin-bottom: 48px;
}

.recent-uploads {
  background: var(--color-surface);
  border-radius: var(--radius-md);
  padding: 24px;
  box-shadow: var(--shadow-sm);
  border: 1px solid var(--color-border-light);
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.section-header h2 {
  font-size: 1.25rem;
  color: var(--color-text);
  margin: 0;
}

.view-all {
  color: var(--color-primary);
  text-decoration: none;
  font-size: 0.875rem;
  transition: color var(--transition);
}

.view-all:hover {
  color: var(--color-primary-dark);
  text-decoration: underline;
}

.no-files {
  text-align: center;
  padding: 32px;
  color: var(--color-text-muted);
}

.recent-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.recent-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  background: var(--color-bg);
  border-radius: var(--radius-sm);
  transition: background var(--transition), box-shadow var(--transition);
}

.recent-item:hover {
  background: var(--color-primary-lighter);
  box-shadow: var(--shadow-sm);
}

.file-icon {
  font-size: 1.5rem;
}

.file-info {
  flex: 1;
  overflow: hidden;
}

.file-name {
  display: block;
  font-weight: 500;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-meta {
  font-size: 0.875rem;
  color: var(--color-text-secondary);
}
</style>
