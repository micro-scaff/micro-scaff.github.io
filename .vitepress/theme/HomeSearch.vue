<script setup lang="ts">

/** 在首页提供搜索入口，并显示当前可见文档和分类数量。 */
import {
  useData
} from "vitepress";

import {
  visibleDocuments
} from "./document-catalog";

const {
  theme
} = useData();

const documentCount = visibleDocuments.length;

const sectionCount = new Set(visibleDocuments.map(doc => {
  return doc.section;
})).size;

/**
 * 通过主题导航的搜索入口打开全站搜索，复用索引和快捷键。
 * @returns {void} 无返回值
 */
function openSearch(): void {

  // 复用主题导航中的搜索弹层、索引和快捷键处理。
  document.querySelector<HTMLButtonElement>(".VPNavBarSearch .VPNavBarSearchButton")?.click();
}
</script>

<template>
  <div class="home-search-entry">
    <button
      v-if="theme.search?.provider === 'local'"
      class="home-search-trigger"
      type="button"
      aria-label="搜索全部技术文档的标题和正文"
      aria-haspopup="dialog"
      aria-keyshortcuts="Control+K Meta+K"
      @click="openSearch"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle
          cx="11"
          cy="11"
          r="7"
        /><path d="m20 20-4-4" />
      </svg>
      <span class="home-search-text">
        搜索技术文档、代码与知识点
      </span>
      <kbd aria-hidden="true">
        <span class="home-search-keymod"></span> K
      </kbd>
    </button>
    <p class="home-search-stats">
      <span><strong>{{ documentCount }}</strong> 篇文档</span>
      <span
        class="home-search-dot"
        aria-hidden="true"
      ></span>
      <span><strong>{{ sectionCount }}</strong> 大知识分类</span>
    </p>
  </div>
</template>

<style scoped>
.home-search-entry {
  margin-top: 20px;
  min-width: 0;
  max-width: 460px;
}

.home-search-trigger {
  display: flex;
  align-items: center;
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid var(--ms-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--ms-surface);
  width: 100%;
  min-height: calc(var(--ms-form-height, 44px) + 4px);
  cursor: pointer;
  text-align: left;
  color: var(--vp-c-text-2);
  transition:
    border-color 180ms ease,
    box-shadow 180ms ease;
  gap: 8px;
}

.home-search-trigger svg {
  flex: none;
  color: var(--vp-c-brand-1);
}

.home-search-text {
  flex: 1;
  min-width: 0;
  line-height: var(--ms-form-line-height, 20px);
  font-size: 14px;
  overflow-wrap: anywhere;
}

.home-search-trigger kbd {
  flex: none;
  padding: 2px 6px;
  border: 1px solid var(--ms-border);
  border-radius: 5px;
  background: var(--ms-surface-muted);
  line-height: 16px;
  font-family: var(--vp-font-family-base);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}

.home-search-keymod::before {
  content: "Ctrl";
}

:global(:root.mac .home-search-entry .home-search-keymod::before) {
  content: "⌘";
}

.home-search-trigger:hover {
  border-color: var(--vp-c-brand-1);
  box-shadow: 0 3px 12px var(--vp-c-brand-soft);
}

.home-search-trigger:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 3px;
}

.home-search-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 12px;
  font-size: var(--ms-font-caption, 13px);
  color: var(--vp-c-text-2);
  gap: 8px;
  font-variant-numeric: tabular-nums;
}

.home-search-stats strong {
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.home-search-dot {
  border-radius: 50%;
  background: currentcolor;
  width: 3px;
  height: 3px;
}

@media (max-width: 959px) {
  .home-search-entry {
    margin-right: auto;
    margin-left: auto;
  }

  .home-search-stats {
    justify-content: center;
  }
}

@media (max-width: 480px) {
  .home-search-trigger kbd {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .home-search-trigger {
    transition: none;
  }
}
</style>
