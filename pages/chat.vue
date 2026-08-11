<template>
  <!-- AI 问答页：在聊天视图与知识库管理视图之间切换，含侧边栏展示已索引文档与 AI 配置 -->
  <div class="chat-page">
    <div class="page-header">
      <div>
        <h1><AppIcon name="robot" :size="24" /> AI Agent 智能助手</h1>
        <p class="subtitle">支持自主调用工具：知识库检索、数学计算、时间查询等</p>
      </div>
      <div class="header-actions">
        <button 
          v-if="currentView === 'chat'" 
          class="btn btn-secondary"
          @click="switchView('manage')"
        >
          <AppIcon name="settings" :size="16" /> 管理知识库
        </button>
        <button 
          v-else 
          class="btn btn-secondary"
          @click="switchView('chat')"
        >
          <AppIcon name="message" :size="16" /> 开始对话
        </button>
      </div>
    </div>

    <div class="page-content">
      <div v-if="currentView === 'chat'" class="chat-view">
        <div class="chat-container">
          <div class="chat-sidebar" v-if="status && (status.indexedDocs.length > 0 || statusLoading)">
            <div class="sidebar-section">
              <h4><AppIcon name="book" :size="16" /> 已索引文档</h4>
              <div v-if="status.indexedDocs.length === 0" class="sidebar-empty">
                <p>还没有文档被索引</p>
                <button class="btn-link" @click="switchView('manage')">去管理</button>
              </div>
              <div v-else class="doc-list">
                <div v-for="doc in status.indexedDocs.slice(0, 5)" :key="doc.docId" class="doc-item">
                  <span class="doc-icon"><AppIcon name="file" :size="16" /></span>
                  <span class="doc-name" :title="doc.fileName">{{ doc.fileName }}</span>
                </div>
                <div v-if="status.indexedDocs.length > 5" class="more-docs">
                  +{{ status.indexedDocs.length - 5 }} 更多...
                </div>
              </div>
            </div>
            <div class="sidebar-section">
              <h4><AppIcon name="robot" :size="16" /> AI 配置</h4>
              <div class="config-info">
                <div class="config-row">
                  <span>模型提供商</span>
                  <strong>{{ status.llmConfig.provider }}</strong>
                </div>
                <div class="config-row">
                  <span>模型名称</span>
                  <strong>{{ status.llmConfig.model }}</strong>
                </div>
                <div class="config-row">
                  <span>状态</span>
                  <strong :class="{ mock: !status.llmConfig.configured }">
                    {{ status.llmConfig.configured ? '✓ 已配置' : '模拟模式' }}
                  </strong>
                </div>
              </div>
              <div v-if="!status.llmConfig.configured" class="config-hint">
                <p>💡 提示：设置真实的 LLM 可获得更好的回答效果</p>
              </div>
            </div>
          </div>
          <div class="chat-main">
            <ChatPanel
              :messages="messages"
              :loading="loading"
              :status="status"
              :pending-count="queuedCount"
              @send="handleSend"
              @clear="clearMessages"
              @manage="switchView('manage')"
            />
          </div>
        </div>
      </div>

      <div v-else class="manage-view">
        <button class="btn btn-secondary mobile-back-btn" @click="switchView('chat')">
          <AppIcon name="message" :size="16" /> 返回对话
        </button>
        <RAGManagement
          :files="files"
          :status="status"
          :loading="statusLoading"
          @index="handleIndex"
          @remove="handleRemove"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useFiles } from '~/composables/useFiles'
import { useRAG } from '~/composables/useRAG'

// 当前视图：chat 聊天 / manage 知识库管理
const currentView = ref<'chat' | 'manage'>('chat')

// 引入文件管理与 RAG 组合式函数
const { files: allFiles, fetchFiles } = useFiles()
const {
  messages,
  loading,
  status,
  statusLoading,
  askQuestion,
  sendAgentQuestion,
  queuedCount,
  fetchStatus,
  indexFiles,
  removeDocIndex,
  clearMessages
} = useRAG()

// 文件列表（透传给管理组件）
const files = computed(() => allFiles.value)

// 处理发送问题：调用 Agent 流式问答（自主调用工具 + 逐字输出）
async function handleSend(question: string) {
  await sendAgentQuestion(question)
}

// 处理建立索引：调用 indexFiles 并提示结果
async function handleIndex(fileIds: string[]) {
  const success = await indexFiles(fileIds)
  if (success) {
    alert('文件索引成功！')
  } else {
    alert('索引失败，请检查文件格式')
  }
}

// 处理移除索引：确认后调用 removeDocIndex
async function handleRemove(docId: string) {
  if (confirm('确定要移除这个文档的索引吗？')) {
    await removeDocIndex(docId)
  }
}

// 切换视图：切到管理视图时刷新文件列表
function switchView(view: 'chat' | 'manage') {
  currentView.value = view
  if (view === 'manage') {
    fetchFiles()
  }
}

// 页面挂载时并行拉取 RAG 状态与文件列表
onMounted(async () => {
  await Promise.all([fetchStatus(), fetchFiles()])
})
</script>

<style scoped>
.chat-page {
  padding: 0;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 24px;
  flex-wrap: wrap;
  gap: 16px;
}

.page-header h1 {
  font-size: 1.875rem;
  color: var(--color-text);
  margin: 0 0 4px 0;
  font-weight: 600;
}

.subtitle {
  color: var(--color-text-secondary);
  margin: 0;
}

.header-actions {
  display: flex;
  gap: 12px;
}

.btn {
  padding: 10px 20px;
  border: none;
  border-radius: var(--radius-sm);
  font-size: 0.9375rem;
  font-weight: 500;
  cursor: pointer;
  transition: var(--transition);
  text-decoration: none;
  display: inline-block;
}

.btn-secondary {
  background: var(--color-border-light);
  color: var(--color-text);
  border: 1px solid var(--color-border);
}

.btn-secondary:hover {
  background: var(--color-border);
}

.page-content {
  min-height: 500px;
}

.chat-view {
  height: calc(100vh - 220px);
  min-height: 500px;
}

.chat-container {
  display: flex;
  gap: 20px;
  height: 100%;
}

.chat-sidebar {
  width: 280px;
  flex-shrink: 0;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: 20px;
  box-shadow: var(--shadow-sm);
  border: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.sidebar-section h4 {
  font-size: 0.875rem;
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin: 0 0 12px 0;
  font-weight: 600;
}

.sidebar-empty {
  text-align: center;
  padding: 16px;
  color: var(--color-text-secondary);
  font-size: 0.875rem;
}

.sidebar-empty p {
  margin: 0 0 8px 0;
}

.btn-link {
  background: none;
  border: none;
  color: var(--color-primary);
  cursor: pointer;
  font-size: 0.875rem;
  padding: 0;
  text-decoration: underline;
}

.doc-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.doc-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: var(--color-bg);
  border-radius: var(--radius-sm);
  font-size: 0.8125rem;
}

.doc-icon {
  flex-shrink: 0;
}

.doc-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text);
}

.more-docs {
  text-align: center;
  color: var(--color-text-muted);
  font-size: 0.75rem;
  padding: 4px;
}

.config-info {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.config-row {
  display: flex;
  justify-content: space-between;
  font-size: 0.8125rem;
  color: var(--color-text-secondary);
}

.config-row strong {
  color: var(--color-text);
  font-weight: 600;
}

.config-row strong.mock {
  color: var(--color-warning);
}

.config-hint {
  background: var(--color-primary-lighter);
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  font-size: 0.75rem;
  color: var(--color-primary-dark);
}

.config-hint p {
  margin: 0;
}

.chat-main {
  flex: 1;
  min-width: 0;
}

.chat-main :deep(.chat-panel) {
  height: 100%;
  border-radius: var(--radius-lg);
}

.manage-view {
  min-height: 500px;
}

/* 移动端管理视图的"返回对话"按钮：默认隐藏，移动端显示 */
.mobile-back-btn {
  display: none;
}

@media (max-width: 640px) {
  .mobile-back-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 16px;
  }
}

@media (max-width: 900px) {
  .chat-container {
    flex-direction: column;
  }

  .chat-sidebar {
    width: 100%;
  }

  .chat-view {
    height: auto;
  }
}

/* 小屏优先保证聊天区：隐藏信息侧边栏，收紧聊天高度 */
@media (max-width: 640px) {
  .chat-page {
    display: flex;
    flex-direction: column;
    /* header 56 + main 上 padding 16 + main 下 padding 84（含底部 Tab 区） */
    height: calc(100vh - 56px - 16px - 84px);
    overflow: hidden;
  }
  .page-content {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .chat-view {
    flex: 1;
    height: auto;
    min-height: 0;
  }
  .chat-sidebar {
    display: none;
  }
  /* 隐藏页面大标题区，让聊天占满可视高度，更像原生聊天 App */
  .page-header {
    flex-shrink: 0;
    display: none;
  }
  .chat-container {
    gap: 0;
    height: 100%;
  }
  .chat-main {
    height: 100%;
  }
  .chat-main :deep(.chat-panel) {
    height: 100%;
  }
}
</style>
