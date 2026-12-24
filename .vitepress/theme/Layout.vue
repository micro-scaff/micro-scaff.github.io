<script setup lang="ts">

/**
 * 站点布局组合层：在默认布局插槽中接入搜索、首页、阅读和预览辅助组件。
 * 页面级功能在各自组件内维护生命周期，避免跨文章导航后残留监听和界面状态。
 */
import type {
  DefaultTheme as DefaultThemeTypes
} from "vitepress";
import DefaultTheme from "vitepress/theme";
import {
  useData
} from "vitepress";

import ImageViewer from "./ImageViewer.vue";
import HeroLogo from "./HeroLogo.vue";
import OutlineTooltip from "./OutlineTooltip.vue";
import HomeSearch from "./HomeSearch.vue";
import SidebarTools from "./SidebarTools.vue";
import ReadingTools from "./ReadingTools.vue";
import RelatedDocuments from "./RelatedDocuments.vue";
import {
  useSearchHighlight
} from "./use-search-highlight";

useSearchHighlight();

const {
  Layout
} = DefaultTheme;

const {
  frontmatter, theme
} = useData<DefaultThemeTypes.Config & { buildTime: string }>();
</script>

<template>
  <Layout>
    <template #home-hero-info-before>
      <p class="home-hero-kicker">
        <span aria-hidden="true"></span> 开发、记录、持续构建
      </p>
    </template>
    <template #home-hero-image>
      <HeroLogo />
    </template>
    <template #home-hero-info-after>
      <HomeSearch />
    </template>
    <template #sidebar-nav-before>
      <div class="sidebar-heading">
        <span>文档导航</span>
      </div>
      <SidebarTools />
    </template>
    <template #doc-before>
      <ReadingTools />
    </template>
    <template #doc-after>
      <RelatedDocuments />
    </template>
    <template #layout-bottom>
      <p
        v-if="frontmatter.layout === 'home'"
        class="build-time"
      >
        站点构建时间：{{ theme.buildTime }}
      </p>
    </template>
  </Layout>
  <ImageViewer />
  <!--
 提示框依赖浏览器 DOM 测量与 body Teleport，只在客户端挂载。
-->
  <ClientOnly>
    <OutlineTooltip />
  </ClientOnly>
</template>

<style scoped>
.build-time {
  position: relative;
  z-index: var(--vp-z-index-footer);
  margin: -2rem 0 0;
  padding-bottom: 2rem;
  background-color: var(--vp-c-bg);
  line-height: 1.7143;
  font-size: 0.875rem;
  font-weight: 500;
  text-align: center;
  color: var(--vp-c-text-2);
}
</style>
