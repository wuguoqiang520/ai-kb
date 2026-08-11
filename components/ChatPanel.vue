<template>
  <!-- 聊天面板组件：展示消息列表（含参考来源与 token 统计）、输入框，支持打字动画与自动滚动 -->
  <div class="chat-panel">
    <div class="chat-header">
      <div class="header-info">
        <span class="header-icon"><AppIcon name="robot" :size="22" /></span>
        <div>
          <h3>AI Agent 助手</h3>
          <p v-if="status?.llmConfig" class="llm-info">
            模型: {{ status.llmConfig.provider }} / {{ status.llmConfig.model }}
            <span v-if="!status.llmConfig.configured" class="mock-badge">(模拟模式)</span>
          </p>
        </div>
      </div>
      <div class="header-actions">
        <button class="manage-btn" @click="$emit('manage')">
          <AppIcon name="settings" :size="15" /> 管理
        </button>
        <button v-if="messages.length > 0" class="clear-btn" @click="$emit('clear')">
          <AppIcon name="trash" :size="15" /> 清空对话
        </button>
      </div>
    </div>

    <div class="chat-messages" ref="messagesContainer">
      <div v-if="messages.length === 0" class="welcome-message">
        <div class="welcome-icon"><AppIcon name="message" :size="48" /></div>
        <h3>你好！我是 AI Agent 助手</h3>
        <p>我能自主调用工具回答问题：知识库检索、数学计算、时间查询等</p>
      </div>

      <div v-for="(message, index) in messages" :key="index" class="message" :class="message.role">
        <div class="message-avatar">
          <span v-if="message.role === 'user'"><AppIcon name="user" :size="18" /></span>
          <span v-else><AppIcon name="robot" :size="18" /></span>
        </div>
        <div class="message-content">
          <!-- Agent 工具调用过程展示 -->
          <div v-if="message.toolCalls && message.toolCalls.length > 0" class="tool-calls">
            <div v-for="(tc, ti) in message.toolCalls" :key="ti" class="tool-call-item" :class="tc.status">
              <div class="tool-call-header">
                <span class="tool-icon"><AppIcon name="wrench" :size="14" /></span>
                <span class="tool-name">{{ toolLabel(tc.name) }}</span>
                <span class="tool-status">{{ tc.status === 'running' ? '执行中…' : '✓ 完成' }}</span>
              </div>
              <div v-if="tc.args && Object.keys(tc.args).length" class="tool-args">
                参数: {{ formatArgs(tc.args) }}
              </div>
              <div v-if="tc.result" class="tool-result">{{ tc.result }}</div>
            </div>
          </div>
          <div v-if="message.content" class="message-text" :class="{ 'typewriter': isStreaming(index) }">
            <span v-html="formatMessage(getDisplayContent(message, index))"></span>
            <span v-if="isStreaming(index) && getDisplayContent(message, index).length < message.content.length" class="typewriter-cursor">|</span>
          </div>

          <div v-if="message.sources && message.sources.length > 0" class="message-sources">
            <span class="sources-label"><AppIcon name="paperclip" :size="14" /> 参考来源：</span>
            <div v-for="(source, si) in message.sources.slice(0, 3)" :key="si" class="source-item">
              <strong>{{ source.fileName }}</strong>
              <span class="source-score">相关度: {{ (source.score * 100).toFixed(1) }}%</span>
            </div>
          </div>

          <div class="message-meta">
            <span v-if="message.usage" class="usage-info">
              tokens: {{ message.usage.totalTokens }}
            </span>
            <span class="time-info">{{ formatTime(message.timestamp) }}</span>
          </div>
        </div>
      </div>

      <div v-if="loading && !streamingActive" class="message assistant">
        <div class="message-avatar">
          <span><AppIcon name="robot" :size="18" /></span>
        </div>
        <div class="message-content">
          <div class="typing-indicator">
            <span></span><span></span><span></span>
          </div>
        </div>
      </div>
    </div>

    <div class="chat-input">
      <div v-if="loading || pendingCount > 0" class="ai-status">
        <span class="status-dot"></span>
        <span class="status-text">AI 正在回答…</span>
        <span v-if="pendingCount > 0" class="queue-badge">还有 {{ pendingCount }} 条待发送</span>
      </div>
      <div class="input-wrapper">
        <textarea
          v-model="inputValue"
          placeholder="输入你的问题..."
          @keydown.enter.prevent="handleKeyDown"
          rows="1"
          ref="textareaRef"
        ></textarea>
        <button
          class="send-btn"
          :disabled="!inputValue.trim()"
          @click="sendMessage"
        >
          <AppIcon name="send" :size="18" />
          <span v-if="pendingCount > 0" class="send-badge">{{ pendingCount }}</span>
        </button>
      </div>
      <p class="input-hint">按 Enter 发送，Shift + Enter 换行</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, nextTick, watch, computed, onUnmounted } from 'vue'
import type { ChatMessage, RAGStatus } from '~/composables/useRAG'

// 消息列表、加载状态、RAG 系统状态由父组件传入
const props = defineProps<{
  messages: ChatMessage[]
  loading: boolean
  status: RAGStatus | null
  pendingCount?: number
}>()

// 发送问题、清空对话、管理知识库事件
const emit = defineEmits<{
  (e: 'send', question: string): void
  (e: 'clear'): void
  (e: 'manage'): void
}>()

// 输入框文本
const inputValue = ref('')
// 输入框 DOM 引用
const textareaRef = ref<HTMLTextAreaElement | null>(null)
// 消息容器 DOM 引用（用于自动滚动）
const messagesContainer = ref<HTMLDivElement | null>(null)

// --- 打字机效果（SSE 逐字输出） ---
// 已显示字符数，逐字递增
const typewriterPos = ref(0)
let typewriterInterval: ReturnType<typeof setInterval> | null = null

// 获取当前流式消息的内容
function getStreamingContent(): string {
  if (!props.loading || props.messages.length === 0) return ''
  const last = props.messages[props.messages.length - 1]
  return last.role === 'assistant' ? last.content : ''
}

// 监听 loading 状态：开始流式时启动打字机，结束时停止并显示完整内容
watch(() => props.loading, (loading) => {
  if (loading) {
    typewriterPos.value = 0
    startTypewriter()
  } else {
    stopTypewriter()
    typewriterPos.value = Infinity // 显示完整内容
  }
})

// 打字机定时器：每 50ms 尝试推进一个字符
// 关键：只有 typewriterPos 落后于内容长度时才推进，否则等待新内容到达
function startTypewriter() {
  if (typewriterInterval) return
  typewriterInterval = setInterval(() => {
    const content = getStreamingContent()
    if (typewriterPos.value < content.length) {
      typewriterPos.value++
    }
  }, 50)
}

function stopTypewriter() {
  if (typewriterInterval) {
    clearInterval(typewriterInterval)
    typewriterInterval = null
  }
}

// 组件卸载时清理定时器
onUnmounted(() => {
  stopTypewriter()
})

// 判断当前消息是否为正在流式输出的消息
function isStreaming(index: number): boolean {
  return props.loading && index === props.messages.length - 1 && props.messages[index]?.role === 'assistant'
}

// 获取显示内容：流式消息按打字机位置截取，否则返回完整内容
function getDisplayContent(msg: ChatMessage, index: number): string {
  if (isStreaming(index) && msg.content) {
    return msg.content.slice(0, typewriterPos.value)
  }
  return msg.content
}

// 滚动到底部的辅助函数
function scrollToBottom() {
  nextTick(() => {
    const container = messagesContainer.value
    if (!container) return
    // 使用 scrollTo 滚动到最底部，兼容性更好
    container.scrollTo({ top: container.scrollHeight, behavior: 'auto' })
  })
}

// 监听消息数量变化：新消息出现时滚动到底部
watch(() => props.messages.length, () => {
  scrollToBottom()
})

// 监听打字机位置变化：逐字输出时自动滚动到底部
watch(typewriterPos, () => {
  scrollToBottom()
})

// 监听输入内容变化：自适应调整输入框高度（最大 120px）
watch(inputValue, () => {
  if (textareaRef.value) {
    textareaRef.value.style.height = 'auto'
    textareaRef.value.style.height = Math.min(textareaRef.value.scrollHeight, 120) + 'px'
  }
})

// 键盘事件处理：Enter 发送，Shift + Enter 换行
function handleKeyDown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    sendMessage()
  }
}

// 发送消息：清空输入并触发 send 事件，重置输入框高度
function sendMessage() {
  const text = inputValue.value.trim()
  if (text) {
    emit('send', text)
    inputValue.value = ''
    if (textareaRef.value) {
      textareaRef.value.style.height = 'auto'
    }
  }
}

// 格式化消息内容：将简易 Markdown 语法（换行/加粗/斜体/代码/列表）转为 HTML
function formatMessage(content: string): string {
  return content
    .replace(/\n/g, '<br>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`(.*?)`/g, '<code>$1</code>')
    .replace(/^- (.*)$/gm, '• $1')
    .replace(/^\d+\. (.*)$/gm, (m) => m)
}

// Agent 流式是否已激活（有工具调用或有内容）：流式激活后不再显示通用 loading 气泡
const streamingActive = computed(() => {
  if (!props.messages.length) return false
  const last = props.messages[props.messages.length - 1]
  return last.role === 'assistant' && (!!last.content || (last.toolCalls && last.toolCalls.length > 0))
})

// 工具名称中文映射
function toolLabel(name: string): string {
  const labels: Record<string, string> = {
    search_knowledge_base: '检索知识库',
    list_documents: '列出文档',
    calculate: '数学计算',
    get_current_datetime: '获取时间'
  }
  return labels[name] || name
}

// 格式化工具参数为可读字符串
function formatArgs(args: any): string {
  if (!args || typeof args !== 'object') return ''
  return Object.entries(args).map(([k, v]) => `${k}=${v}`).join(', ')
}

// 格式化时间戳为中文时分显示
function formatTime(isoString: string): string {
  const date = new Date(isoString)
  return date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit'
  })
}
</script>

<style scoped>
.chat-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
  overflow: hidden;
  border: 1px solid var(--color-border);
}

.chat-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 20px;
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
}

.header-info {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

/* 管理按钮默认隐藏（桌面端用侧边栏入口），移动端显示 */
.manage-btn {
  display: none;
  background: var(--color-border-light);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  font-size: 0.875rem;
  cursor: pointer;
  transition: var(--transition);
  flex-shrink: 0;
  white-space: nowrap;
  align-items: center;
  gap: 6px;
}

.manage-btn:hover {
  background: var(--color-border);
  color: var(--color-text);
}

@media (max-width: 640px) {
  .manage-btn {
    display: inline-flex;
  }
}

.header-icon {
  font-size: 1.5rem;
  flex-shrink: 0;
}

.chat-header h3 {
  margin: 0;
  font-size: 1rem;
  color: var(--color-text);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.llm-info {
  margin: 2px 0 0;
  font-size: 0.75rem;
  color: var(--color-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mock-badge {
  background: var(--color-border-light);
  color: var(--color-text-secondary);
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  margin-left: 4px;
}

.clear-btn {
  background: var(--color-border-light);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  font-size: 0.875rem;
  cursor: pointer;
  transition: var(--transition);
  flex-shrink: 0;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.clear-btn:hover {
  background: var(--color-border);
  color: var(--color-text);
}

.chat-messages {
  flex: 1;
  overflow-y: auto;
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  background: var(--color-bg);
}

.welcome-message {
  text-align: center;
  padding: 48px 24px;
  color: var(--color-text-secondary);
}

.welcome-icon {
  font-size: 3rem;
  margin-bottom: 16px;
}

.welcome-message h3 {
  color: var(--color-text);
  margin-bottom: 8px;
}

.welcome-message p {
  margin-bottom: 0;
}

.message {
  display: flex;
  gap: 12px;
  max-width: 85%;
}

.message.user {
  align-self: flex-end;
  flex-direction: row-reverse;
}

.message.assistant {
  align-self: flex-start;
}

.message-avatar {
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.125rem;
}

.message.user .message-avatar {
  background: var(--color-primary);
}

.message.assistant .message-avatar {
  background: var(--color-primary-lighter);
}

.message-content {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.message.user .message-content {
  align-items: flex-end;
}

.message-text {
  padding: 12px 16px;
  border-radius: var(--radius-md);
  line-height: 1.6;
  white-space: pre-wrap;
  word-wrap: break-word;
}

/* Agent 工具调用过程展示 */
.tool-calls {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  max-width: 420px;
}

.tool-call-item {
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 8px 12px;
  font-size: 0.8125rem;
}

.tool-call-item.running {
  border-color: var(--color-primary);
  animation: tool-pulse 1.5s ease-in-out infinite;
}

.tool-call-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  color: var(--color-text);
}

.tool-icon { font-size: 0.875rem; }

.tool-name { color: var(--color-primary); }

.tool-status {
  margin-left: auto;
  font-size: 0.7rem;
  color: var(--color-text-secondary);
  font-weight: 400;
}

.tool-call-item.running .tool-status { color: var(--color-primary); }

.tool-args {
  margin-top: 4px;
  font-size: 0.7rem;
  color: var(--color-text-secondary);
  font-family: monospace;
}

.tool-result {
  margin-top: 6px;
  padding: 6px 8px;
  background: var(--color-surface);
  border-radius: 4px;
  font-size: 0.7rem;
  color: var(--color-text-secondary);
  max-height: 120px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

@keyframes tool-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.6; }
}

.message.user .message-text {
  background: var(--color-primary);
  color: white;
  border-bottom-right-radius: 4px;
}

.message.assistant .message-text {
  background: var(--color-border-light);
  color: var(--color-text);
  border-bottom-left-radius: 4px;
}

.message-text :deep(code) {
  background: rgba(0, 0, 0, 0.08);
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 0.875em;
}

.message.user .message-text :deep(code) {
  background: rgba(255, 255, 255, 0.2);
}

.message-sources {
  background: var(--color-surface);
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  font-size: 0.8125rem;
  border: 1px solid var(--color-border);
}

.sources-label {
  display: block;
  color: var(--color-text-secondary);
  margin-bottom: 6px;
}

.source-item {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 0;
  color: var(--color-text);
}

.source-score {
  color: var(--color-text-muted);
  font-size: 0.75rem;
}

.message-meta {
  display: flex;
  gap: 12px;
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.typing-indicator {
  display: flex;
  gap: 4px;
  padding: 12px 16px;
  background: var(--color-border-light);
  border-radius: var(--radius-md);
}

.typing-indicator span {
  width: 8px;
  height: 8px;
  background: var(--color-text-muted);
  border-radius: 50%;
  animation: bounce 1.4s infinite ease-in-out both;
}

.typing-indicator span:nth-child(1) { animation-delay: -0.32s; }
.typing-indicator span:nth-child(2) { animation-delay: -0.16s; }

@keyframes bounce {
  0%, 80%, 100% { transform: scale(0); }
  40% { transform: scale(1); }
}

/* 打字机光标闪烁动画 */
.typewriter-cursor {
  display: inline-block;
  color: var(--color-primary);
  font-weight: bold;
  animation: blink 0.8s step-end infinite;
  margin-left: 1px;
}

@keyframes blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0; }
}

.chat-input {
  padding: 16px 20px;
  background: var(--color-surface);
  border-top: 1px solid var(--color-border);
}

.ai-status {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 4px 10px;
  font-size: 0.8125rem;
  color: var(--color-text-secondary);
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--color-primary);
  animation: status-pulse 1.2s ease-in-out infinite;
}

.status-text {
  font-weight: 500;
}

.queue-badge {
  margin-left: auto;
  background: var(--color-primary-lighter);
  color: var(--color-primary-dark);
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 0.75rem;
  white-space: nowrap;
}

@keyframes status-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

.input-wrapper {
  display: flex;
  gap: 12px;
  align-items: flex-end;
  background: var(--color-bg);
  border-radius: var(--radius-md);
  padding: 8px 8px 8px 16px;
  border: 1px solid var(--color-border);
  transition: var(--transition);
}

.input-wrapper:focus-within {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-lighter);
}

.input-wrapper textarea {
  flex: 1;
  border: none;
  background: transparent;
  resize: none;
  outline: none;
  font-size: 0.9375rem;
  line-height: 1.5;
  max-height: 120px;
  padding: 6px 0;
  color: var(--color-text);
}

.input-wrapper textarea::placeholder {
  color: var(--color-text-muted);
}

.send-btn {
  background: var(--color-primary);
  border: none;
  color: white;
  width: 40px;
  height: 40px;
  position: relative;
  flex-shrink: 0;
  border-radius: var(--radius-sm);
  font-size: 1rem;
  cursor: pointer;
  transition: var(--transition);
  display: flex;
  align-items: center;
  justify-content: center;
}

.send-btn:hover:not(:disabled) {
  background: var(--color-primary-dark);
  transform: scale(1.05);
}

.send-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.send-badge {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--color-warning);
  color: white;
  font-size: 0.6875rem;
  line-height: 18px;
  text-align: center;
  pointer-events: none;
}

.input-hint {
  text-align: center;
  font-size: 0.75rem;
  color: var(--color-text-muted);
  margin: 8px 0 0;
}
</style>
