<!--
  app.vue — Nuxt 应用的根组件
  所有页面都会被包裹在 NuxtLayout 中渲染
  - NuxtLayout: 使用 layouts/default.vue 作为页面布局框架（含导航栏、页脚）
  - NuxtPage: 路由出口，根据 URL 渲染对应的 pages/*.vue 页面
-->
<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
