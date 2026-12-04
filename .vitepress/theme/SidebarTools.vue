<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vitepress';
import { filterSidebar, type SidebarEntry } from './sidebar-filter';

const route = useRoute();
const root = ref<HTMLElement>();
const input = ref<HTMLInputElement>();
const query = ref('');
const resultCount = ref(0);
const hasGroups = ref(false);
let nav: HTMLElement | null = null;
let observer: MutationObserver | undefined;
let frame: number | undefined;
let consumedEscape = false;

const itemSelector = '.VPSidebarItem';
const groupSelector = ':scope > .group';
const caretSelector = `${itemSelector} > .item > button.caret`;
const hiddenAttribute = 'data-ms-sidebar-filter-hidden';
const branchAttribute = 'data-ms-sidebar-filter-branch';
const filteringAttribute = 'data-ms-sidebar-filtering';

function parseItem(element: HTMLElement): SidebarEntry<HTMLElement> {
  return {
    value: element,
    title: element.querySelector(':scope > .item .text')?.textContent || '',
    isLink: Boolean(element.querySelector(':scope > .item > a.link')),
    children: Array.from(element.querySelectorAll<HTMLElement>(`:scope > .items > li > ${itemSelector}`), parseItem)
  };
}

function clearMarks() {
  if (!nav) return;
  nav.removeAttribute(filteringAttribute);
  nav.querySelectorAll(`[${hiddenAttribute}], [${branchAttribute}]`).forEach(element => {
    element.removeAttribute(hiddenAttribute);
    element.removeAttribute(branchAttribute);
  });
}

function refresh() {
  if (!nav) return;
  const carets = nav.querySelectorAll<HTMLButtonElement>(caretSelector);
  hasGroups.value = carets.length > 0;
  for (const caret of carets) {
    const title = caret.parentElement?.querySelector('.text')?.textContent?.trim();
    if (title) caret.setAttribute('aria-label', `切换「${title}」目录`);
  }
  clearMarks();
  if (!query.value.trim()) {
    resultCount.value = 0;
    return;
  }
  const groups = Array.from(nav.querySelectorAll<HTMLElement>(groupSelector));
  const entries = groups.flatMap(group => Array.from(group.querySelectorAll<HTMLElement>(`:scope > ${itemSelector}`), parseItem));
  const { visible, expanded, count } = filterSidebar(entries, query.value);
  nav.setAttribute(filteringAttribute, '');
  nav.querySelectorAll<HTMLElement>(itemSelector).forEach(item => {
    item.toggleAttribute(hiddenAttribute, !visible.has(item));
    item.toggleAttribute(branchAttribute, expanded.has(item));
  });
  groups.forEach(group => {
    const item = group.querySelector<HTMLElement>(`:scope > ${itemSelector}`);
    group.toggleAttribute(hiddenAttribute, !item || !visible.has(item));
  });
  resultCount.value = count;
}

function scheduleRefresh() {
  if (frame !== undefined) return;
  frame = requestAnimationFrame(() => {
    frame = undefined;
    refresh();
  });
}

function clearFilter(focus = false) {
  query.value = '';
  clearMarks();
  resultCount.value = 0;
  if (focus) input.value?.focus();
}

function handleEscapeDown(event: KeyboardEvent) {
  if (!query.value || event.isComposing) return;
  // Let VitePress close the mobile menu on Escape only after the filter is clear.
  consumedEscape = true;
  event.stopPropagation();
  event.preventDefault();
  clearFilter(true);
}

function handleEscapeUp(event: KeyboardEvent) {
  if (!consumedEscape) return;
  consumedEscape = false;
  event.stopPropagation();
  event.preventDefault();
}

function preventFilteredToggle(event: MouseEvent) {
  if (!query.value.trim() || !(event.target instanceof Element)) return;
  const row = event.target.closest(`${itemSelector} > .item`);
  // Filtering opens the necessary branches via CSS only. Do not let a folder
  // title click silently change its underlying collapsed state in this mode.
  if (row && !row.querySelector(':scope > .link')) {
    event.stopPropagation();
    event.preventDefault();
  }
}

function toggleAll(expand: boolean) {
  if (!nav || query.value.trim()) return;
  for (const caret of nav.querySelectorAll<HTMLButtonElement>(caretSelector)) {
    const item = caret.closest(itemSelector);
    // Keep the current document visible when collapsing the remaining groups.
    const shouldExpand = expand || Boolean(item?.classList.contains('has-active'));
    if ((caret.getAttribute('aria-expanded') === 'true') !== shouldExpand) caret.click();
  }
}

watch(query, refresh, { flush: 'post' });
watch(() => route.path, () => {
  clearFilter();
  // VitePress reuses the sidebar for articles in one category, but replaces its
  // menu nodes for other categories. Refresh after either kind of navigation.
  void nextTick(scheduleRefresh);
}, { flush: 'post' });

onMounted(() => {
  nav = root.value?.closest<HTMLElement>('#VPSidebarNav') ?? null;
  if (!nav) return;
  const sidebarLabel = nav.querySelector('#sidebar-aria-label');
  if (sidebarLabel) sidebarLabel.textContent = '文档导航';
  refresh();
  nav.addEventListener('click', preventFilteredToggle, true);
  observer = new MutationObserver(records => {
    if (records.some(record => !root.value?.contains(record.target))) scheduleRefresh();
  });
  // Only watch native menu node replacements; our own filter attributes do not
  // trigger the observer or cause any reactive collapse-state changes.
  observer.observe(nav, { childList: true, subtree: true });
});

onBeforeUnmount(() => {
  observer?.disconnect();
  if (frame !== undefined) cancelAnimationFrame(frame);
  nav?.removeEventListener('click', preventFilteredToggle, true);
  clearMarks();
  nav = null;
});
</script>

<template>
  <div ref="root" class="sidebar-tools">
    <div class="sidebar-tools__search">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/></svg>
      <input
        ref="input"
        v-model="query"
        type="search"
        aria-label="筛选当前分类的文档目录"
        aria-controls="VPSidebarNav"
        placeholder="筛选文档目录…"
        autocomplete="off"
        @keydown.esc="handleEscapeDown"
        @keyup.esc="handleEscapeUp"
      />
      <button v-if="query" class="sidebar-tools__clear" type="button" aria-label="清除目录筛选" @click="clearFilter(true)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </div>
    <div v-if="hasGroups" class="sidebar-tools__actions">
      <button type="button" :disabled="Boolean(query.trim())" aria-label="展开全部目录" @click="toggleAll(true)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 8 4-4 4 4m-8 8 4 4 4-4"/></svg>
        展开全部
      </button>
      <button type="button" :disabled="Boolean(query.trim())" aria-label="折叠目录，保留当前文档" title="保留当前文档的目录" @click="toggleAll(false)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 4 4 4 4-4m-8 16 4-4 4 4"/></svg>
        折叠目录
      </button>
    </div>
    <p class="sidebar-tools__status" role="status" aria-live="polite">{{ query.trim() ? (resultCount ? `找到 ${resultCount} 篇文档` : '未找到匹配的目录，请更换关键词。') : '' }}</p>
  </div>
</template>

<style scoped>
.sidebar-tools {
  margin-bottom: 12px;
  min-width: 0;
}
.sidebar-tools__search {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: var(--ms-form-height, 44px);
  gap: 8px;
  padding: 0 var(--ms-form-padding, 12px);
  color: var(--vp-c-text-2);
  background: var(--ms-surface, var(--vp-c-bg));
  border: 1px solid var(--ms-border, var(--vp-c-divider));
  border-radius: var(--ms-form-radius, 8px);
  transition: border-color 150ms ease, box-shadow 150ms ease;
}
.sidebar-tools__search:focus-within {
  border-color: var(--vp-c-brand-1);
  box-shadow: 0 0 0 2px var(--vp-c-brand-soft);
}
.sidebar-tools__search > svg,
.sidebar-tools__clear svg,
.sidebar-tools__actions svg {
  flex-shrink: 0;
}
.sidebar-tools__search input {
  flex: 1;
  min-width: 0;
  width: 0;
  min-height: calc(var(--ms-form-height, 44px) - 2px);
  color: var(--vp-c-text-1);
  font: inherit;
  font-size: 13px;
  line-height: var(--ms-form-line-height, 20px);
  outline: none;
  background: transparent;
}
.sidebar-tools__search input::placeholder {
  color: var(--vp-c-text-2);
}
.sidebar-tools__search input::-webkit-search-cancel-button {
  appearance: none;
}
.sidebar-tools__clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  min-width: var(--ms-form-compact-height, 32px);
  min-height: var(--ms-form-compact-height, 32px);
  /* 图标居中于按钮并维持搜索框两端相近的视觉留白。 */
  margin-inline-end: -8px;
  color: var(--vp-c-text-2);
  border-radius: 6px;
  cursor: pointer;
}
.sidebar-tools__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.sidebar-tools__actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-height: var(--ms-form-compact-height, 32px);
  gap: 6px;
  padding: 4px 6px;
  color: var(--vp-c-text-2);
  border: 1px solid var(--ms-border, var(--vp-c-divider));
  border-radius: var(--ms-form-radius, 8px);
  font-size: 12px;
  line-height: var(--ms-form-line-height, 20px);
  white-space: nowrap;
  cursor: pointer;
}
.sidebar-tools__actions button:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
@media (hover: hover) {
  .sidebar-tools__clear:hover,
  .sidebar-tools__actions button:not(:disabled):hover {
    color: var(--vp-c-brand-1);
    background: var(--vp-c-brand-soft);
  }
}
.sidebar-tools__clear:focus-visible,
.sidebar-tools__actions button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}
.sidebar-tools__status {
  margin: 8px 2px 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}
.sidebar-tools__status:empty {
  margin: 0;
}
@media (max-width: 959px), (pointer: coarse) {
  .sidebar-tools__search input {
    font-size: 16px;
  }
  .sidebar-tools__actions button,
  .sidebar-tools__clear {
    min-height: var(--ms-form-height, 44px);
  }
  .sidebar-tools__clear {
    min-width: var(--ms-form-height, 44px);
    /* 清空按钮出现时不抬高输入框，避免搜索过滤使下方目录上下跳动。 */
    margin-block: -1px;
    margin-inline-end: calc(-1 * var(--ms-form-padding, 12px));
  }
}
@media (prefers-reduced-motion: reduce) {
  .sidebar-tools__search {
    transition: none;
  }
}
/* Filtering deliberately leaves native Vue collapse refs untouched. Once the
 * filter attributes go away, the original tree state is restored automatically. */
:global(#VPSidebarNav [data-ms-sidebar-filter-hidden]) {
  display: none !important;
}
:global(#VPSidebarNav[data-ms-sidebar-filtering] .VPSidebarItem[data-ms-sidebar-filter-branch] > .items) {
  display: block;
}
:global(#VPSidebarNav[data-ms-sidebar-filtering] .VPSidebarItem > .item > .caret) {
  display: none;
}
:global(#VPSidebarNav[data-ms-sidebar-filtering] .VPSidebarItem.collapsible:not(.is-link) > .item) {
  cursor: default;
}
</style>
