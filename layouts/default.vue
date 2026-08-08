<!--
  全局默认布局组件：包含顶部导航栏、主内容区和底部页脚
  - 导航栏：品牌标识 + 导航链接
  - 主内容区：通过 slot 渲染各页面内容
  - 页脚：版权信息
-->
<template>
  <div class="app-container">
    <header class="app-header">
      <div class="header-content">
        <NuxtLink to="/" class="logo">
          <span class="logo-icon">📚</span>
          <span class="logo-text">吴国强的知识库</span>
        </NuxtLink>
        <div class="header-right">
          <nav class="nav-links">
            <NuxtLink to="/" class="nav-link">首页</NuxtLink>
            <NuxtLink to="/upload" class="nav-link">上传文件</NuxtLink>
            <NuxtLink to="/chat" class="nav-link">🤖 小强问答</NuxtLink>
          </nav>
          <div class="header-info">
            <span v-if="weatherInfo.loaded && weatherInfo.city" class="info-item info-location" :title="weatherInfo.feelsLike ? `体感 ${weatherInfo.feelsLike}°C` : ''">
              📍 {{ weatherInfo.city }}
            </span>
            <span v-if="weatherInfo.loaded && weatherInfo.temp" class="info-item info-weather">
              🌤️ {{ weatherInfo.temp }}°C {{ weatherInfo.desc }}
            </span>
            <span class="info-item info-date">{{ formattedDate }}</span>
          </div>
        </div>
      </div>
    </header>
    <main class="app-main">
      <slot />
    </main>
    <footer class="app-footer">
      <p>&copy; {{ new Date().getFullYear() }} 吴国强的知识库 · 小强问答</p>
    </footer>
  </div>
</template>

<script setup lang="ts">
const { formattedDate, weatherInfo } = useHeaderInfo()
</script>

<style scoped>
.app-container {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

/* 导航栏 — 干净的白底设计，底部细线分隔 */
.app-header {
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
  position: sticky;
  top: 0;
  z-index: 100;
  backdrop-filter: blur(8px);
  background-color: rgba(255, 255, 255, 0.85);
}

.header-content {
  max-width: 1200px;
  margin: 0 auto;
  padding: 0 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 60px;
}

/* 品牌标识 */
.logo {
  display: flex;
  align-items: center;
  gap: 10px;
  text-decoration: none;
  color: var(--color-text);
  font-size: 1.125rem;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.logo-icon {
  font-size: 1.5rem;
}

/* 导航右侧区域：导航链接 + 信息栏 */
.header-right {
  display: flex;
  align-items: center;
  gap: 20px;
}

/* 信息栏：位置 + 天气 + 日期时间 */
.header-info {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 0.75rem;
  color: var(--color-text-muted);
  padding-left: 16px;
  border-left: 1px solid var(--color-border);
  white-space: nowrap;
}

.info-item {
  display: inline-flex;
  align-items: center;
}

.info-location {
  cursor: default;
}

.info-weather {
  cursor: default;
}

.info-date {
  font-variant-numeric: tabular-nums;
}

/* 小屏隐藏位置和天气，只保留日期 */
@media (max-width: 900px) {
  .info-location,
  .info-weather {
    display: none;
  }
}

@media (max-width: 600px) {
  .header-info {
    display: none;
  }
}

/* 导航链接 */
.nav-links {
  display: flex;
  gap: 4px;
}

.nav-link {
  color: var(--color-text-secondary);
  text-decoration: none;
  padding: 8px 16px;
  border-radius: var(--radius-sm);
  font-size: 0.875rem;
  font-weight: 500;
  transition: all var(--transition);
}

.nav-link:hover {
  background: var(--color-border-light);
  color: var(--color-text);
  text-decoration: none;
}

.nav-link.router-link-active {
  background: var(--color-primary-lighter);
  color: var(--color-primary);
}

/* 主内容区 */
.app-main {
  flex: 1;
  max-width: 1200px;
  width: 100%;
  margin: 0 auto;
  padding: 32px 24px;
}

/* 页脚 */
.app-footer {
  border-top: 1px solid var(--color-border);
  text-align: center;
  padding: 20px;
  color: var(--color-text-muted);
  font-size: 0.8125rem;
}
</style>
