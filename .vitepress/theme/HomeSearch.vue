<script setup lang="ts">
import { useData } from "vitepress";
import catalog from "../generated/documents.json";

const { theme } = useData();
const visibleDocuments = catalog.documents.filter(doc => !doc.relative.startsWith('interview-files/'));
const documentCount = visibleDocuments.length;
const sectionCount = new Set(visibleDocuments.map(doc => doc.section)).size;

function openSearch() {
  // Keep a single search dialog, index, keyboard handler and highlighting pipeline.
  // The existing VitePress navbar button owns them on every screen size.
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
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" />
      </svg>
      <span class="home-search-text">搜索技术文档、代码与知识点</span>
      <kbd aria-hidden="true"><span class="home-search-keymod" /> K</kbd>
    </button>
    <p class="home-search-stats">
      <span><strong>{{ documentCount }}</strong> 篇文档</span>
      <span class="home-search-dot" aria-hidden="true" />
      <span><strong>{{ sectionCount }}</strong> 大知识分类</span>
    </p>
  </div>
</template>

<style scoped>
.home-search-entry {
  margin-top: 20px;
  max-width: 460px;
  min-width: 0;
}

.home-search-trigger {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: calc(var(--ms-form-height, 44px) + 4px);
  padding: 8px var(--ms-form-padding, 12px);
  gap: 8px;
  border: 1px solid var(--ms-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--ms-surface);
  text-align: left;
  color: var(--vp-c-text-2);
  cursor: pointer;
  transition: border-color 180ms ease, box-shadow 180ms ease;
}

.home-search-trigger svg {
  flex: none;
  color: var(--vp-c-brand-1);
}

.home-search-text {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  line-height: var(--ms-form-line-height, 20px);
  overflow-wrap: anywhere;
}

.home-search-trigger kbd {
  flex: none;
  padding: 2px 6px;
  border: 1px solid var(--ms-border);
  border-radius: 5px;
  background: var(--ms-surface-muted);
  font-family: var(--vp-font-family-base);
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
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
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  color: var(--vp-c-text-2);
  font-size: var(--ms-font-caption, 13px);
  font-variant-numeric: tabular-nums;
}

.home-search-stats strong {
  color: var(--vp-c-text-1);
  font-weight: 650;
}

.home-search-dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: currentColor;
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
  .home-search-trigger { transition: none; }
}
</style>
