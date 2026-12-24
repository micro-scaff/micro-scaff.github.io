<script setup lang="ts">

/** 增强主题原生侧栏的筛选和展开操作，保留每个目录已有的折叠状态。 */
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch
} from "vue";

import {
  useRoute
} from "vitepress";

import {
  filterSidebar
} from "./sidebar-filter";
import type {
  SidebarEntry
} from "./sidebar-filter";

const route = useRoute();

const root = ref<HTMLElement>();

const input = ref<HTMLInputElement>();

const query = ref("");

const resultCount = ref(0);

const hasGroups = ref(false);

// 筛选标记挂在主题的导航节点上，离开页面时按实例清理节点、监听和待处理帧。
const sidebar: {
  nav: HTMLElement | null;
  observer?: MutationObserver;
  frame?: number;
  consumedEscape: boolean;
} = {
  nav: null,
  consumedEscape: false
};

const itemSelector = ".VPSidebarItem";

const groupSelector = ":scope > .group";

const caretSelector = `${itemSelector} > .item > button.caret`;

const hiddenAttribute = "data-ms-sidebar-filter-hidden";

const branchAttribute = "data-ms-sidebar-filter-branch";

const filteringAttribute = "data-ms-sidebar-filtering";

/**
 * 递归读取主题菜单的标题、链接类型及直属子目录。
 * @param element 当前菜单项的根元素。
 * @returns 保留元素引用的侧栏树节点。
 */
function parseItem(element: HTMLElement): SidebarEntry<HTMLElement> {
  return {
    value: element,
    title: element.querySelector(":scope > .item .text")?.textContent || "",
    isLink: Boolean(element.querySelector(":scope > .item > a.link")),
    children: Array.from(element.querySelectorAll<HTMLElement>(`:scope > .items > li > ${itemSelector}`), parseItem)
  };
}

/**
 * 移除临时筛选属性，恢复主题原有的目录折叠状态。
 * @returns {void} 无返回值
 */
function clearMarks(): void {
  if (!sidebar.nav) {
    return;
  }

  sidebar.nav.removeAttribute(filteringAttribute);

  for (const element of sidebar.nav.querySelectorAll(`[${CSS.escape(hiddenAttribute)}], [${CSS.escape(branchAttribute)}]`)) {
    element.removeAttribute(hiddenAttribute);
    element.removeAttribute(branchAttribute);
  }
}

/**
 * 根据当前关键词更新目录可见性、展开分支和可访问标签。
 * @returns {void} 无返回值
 */
function refresh(): void {
  if (!sidebar.nav) {
    return;
  }

  const carets = sidebar.nav.querySelectorAll<HTMLButtonElement>(caretSelector);

  hasGroups.value = carets.length > 0;

  for (const caret of carets) {
    const title = caret.parentElement?.querySelector(".text")?.textContent?.trim();

    if (title) {
      caret.setAttribute("aria-label", `切换「${title}」目录`);
    }
  }

  clearMarks();

  if (!query.value.trim()) {
    resultCount.value = 0;

    return;
  }

  const groups = [
    ...sidebar.nav.querySelectorAll<HTMLElement>(groupSelector)
  ];

  const entries = groups.flatMap(group => {
    return Array.from(group.querySelectorAll<HTMLElement>(`:scope > ${itemSelector}`), parseItem);
  });

  const {
    visible, expanded, count
  } = filterSidebar(entries, query.value);

  sidebar.nav.setAttribute(filteringAttribute, "");

  for (const item of sidebar.nav.querySelectorAll<HTMLElement>(itemSelector)) {
    item.toggleAttribute(hiddenAttribute, !visible.has(item));
    item.toggleAttribute(branchAttribute, expanded.has(item));
  }

  for (const group of groups) {
    const item = group.querySelector<HTMLElement>(`:scope > ${itemSelector}`);

    group.toggleAttribute(hiddenAttribute, !item || !visible.has(item));
  }

  resultCount.value = count;
}

/**
 * 合并同一帧内主题引起的多次菜单节点替换。
 * @returns {void} 无返回值
 */
function scheduleRefresh(): void {
  if (sidebar.frame !== undefined) {
    return;
  }

  sidebar.frame = requestAnimationFrame(() => {
    sidebar.frame = undefined;
    refresh();
  });
}

/**
 * 清空关键词及筛选计数，按需恢复输入焦点。
 * @param focus 是否聚焦筛选输入框，默认为否。
 * @returns {void} 无返回值
 */
function clearFilter(focus = false): void {
  query.value = "";
  clearMarks();
  resultCount.value = 0;

  if (focus) {
    input.value?.focus();
  }
}

/**
 * 有筛选条件时优先清空筛选，避免同时关闭移动端菜单。
 * @param event Escape 键按下事件。
 * @returns {void} 无返回值
 */
function handleEscapeDown(event: KeyboardEvent): void {
  if (!query.value || event.isComposing) {
    return;
  }

  // 首次 Escape 清除筛选，再次按下时才允许主题关闭手机侧栏。
  sidebar.consumedEscape = true;
  event.stopPropagation();
  event.preventDefault();
  clearFilter(true);
}

/**
 * 仅拦截已用于清空筛选的 Escape 松开事件。
 * @param event Escape 键松开事件。
 * @returns {void} 无返回值
 */
function handleEscapeUp(event: KeyboardEvent): void {
  if (!sidebar.consumedEscape) {
    return;
  }

  sidebar.consumedEscape = false;
  event.stopPropagation();
  event.preventDefault();
}

/**
 * 筛选期间禁止改变目录真实折叠状态，文档链接仍可跳转。
 * @param event 侧栏捕获阶段的点击事件。
 * @returns {void} 无返回值
 */
function preventFilteredToggle(event: MouseEvent): void {
  if (!query.value.trim() || !(event.target instanceof Element)) {
    return;
  }

  const row = event.target.closest(`${itemSelector} > .item`);

  // 筛选仅用 CSS 临时展开命中目录，拦截点击以保留原本的折叠状态。
  if (row && !row.querySelector(":scope > .link")) {
    event.stopPropagation();
    event.preventDefault();
  }
}

/**
 * 统一展开或收起各级目录，收起时保留当前文章所在分支。
 * @param expand 是否展开全部目录。
 * @returns {void} 无返回值
 */
function toggleAll(expand: boolean): void {
  if (!sidebar.nav || query.value.trim()) {
    return;
  }

  for (const caret of sidebar.nav.querySelectorAll<HTMLButtonElement>(caretSelector)) {
    const item = caret.closest(itemSelector);

    // 全部收起时，保留当前文档所在的分组。
    const shouldExpand = expand || Boolean(item?.classList.contains("has-active"));

    if ((caret.getAttribute("aria-expanded") === "true") !== shouldExpand) {
      caret.click();
    }
  }
}

watch(query, refresh, {
  flush: "post"
});
watch(() => {
  return route.path;
}, () => {
  clearFilter();

  // 跨分类可能替换菜单节点，在主题完成更新后再应用筛选。
  void nextTick(scheduleRefresh);
}, {
  flush: "post"
});

onMounted(() => {
  sidebar.nav = root.value?.closest<HTMLElement>("#VPSidebarNav") ?? null;

  if (!sidebar.nav) {
    return;
  }

  const sidebarLabel = sidebar.nav.querySelector("#sidebar-aria-label");

  if (sidebarLabel) {
    sidebarLabel.textContent = "文档导航";
  }

  refresh();
  sidebar.nav.addEventListener("click", preventFilteredToggle, {
    capture: true
  });
  sidebar.observer = new MutationObserver(records => {
    if (records.some(record => {
      return !root.value?.contains(record.target);
    })) {
      scheduleRefresh();
    }
  });

  // 只监听节点替换，忽略筛选标记的属性变化，避免重复触发刷新。
  sidebar.observer.observe(sidebar.nav, {
    childList: true,
    subtree: true
  });
});

onBeforeUnmount(() => {
  sidebar.observer?.disconnect();

  if (sidebar.frame !== undefined) {
    cancelAnimationFrame(sidebar.frame);
  }

  sidebar.nav?.removeEventListener("click", preventFilteredToggle, true);
  clearMarks();
  sidebar.nav = null;
});
</script>

<template>
  <div
    ref="root"
    class="sidebar-tools"
  >
    <div class="sidebar-tools__search">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <circle
          cx="11"
          cy="11"
          r="7"
        /><path d="m16 16 4 4" />
      </svg>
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
      <button
        v-if="query"
        class="sidebar-tools__clear"
        type="button"
        aria-label="清除目录筛选"
        @click="clearFilter(true)"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
    <div
      v-if="hasGroups"
      class="sidebar-tools__actions"
    >
      <button
        type="button"
        :disabled="Boolean(query.trim())"
        aria-label="展开全部目录"
        @click="toggleAll(true)"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m8 8 4-4 4 4m-8 8 4 4 4-4" />
        </svg>
        展开全部
      </button>
      <button
        type="button"
        :disabled="Boolean(query.trim())"
        aria-label="折叠目录，保留当前文档"
        title="保留当前文档的目录"
        @click="toggleAll(false)"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m8 4 4 4 4-4m-8 16 4-4 4 4" />
        </svg>
        折叠目录
      </button>
    </div>
    <p
      class="sidebar-tools__status"
      role="status"
      aria-live="polite"
    >
      {{ query.trim() ? (resultCount ? `找到 ${resultCount} 篇文档` : '未找到匹配的目录，请更换关键词。') : '' }}
    </p>
  </div>
</template>

<style scoped>
.sidebar-tools {
  margin-bottom: 12px;
  min-width: 0;
}

.sidebar-tools__search {
  display: flex;
  align-items: center;
  position: relative;
  padding: 0 var(--ms-form-padding, 12px);
  border: 1px solid var(--ms-border, var(--vp-c-divider));
  border-radius: var(--ms-form-radius, 8px);
  background: var(--ms-surface, var(--vp-c-bg));
  min-width: 0;
  min-height: var(--ms-form-height, 44px);
  color: var(--vp-c-text-2);
  transition:
    border-color 150ms ease,
    box-shadow 150ms ease;
  gap: 8px;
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
  outline: none;
  background: transparent;
  width: 0;
  min-width: 0;
  min-height: calc(var(--ms-form-height, 44px) - 2px);
  line-height: var(--ms-form-line-height, 20px);
  font-family: inherit;
  font-size: 13px;
  color: var(--vp-c-text-1);
}

.sidebar-tools__search input::placeholder {
  color: var(--vp-c-text-2);
}

.sidebar-tools__search input::-webkit-search-cancel-button {
  appearance: none;
}

.sidebar-tools__clear {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  min-width: var(--ms-form-compact-height, 32px);
  min-height: var(--ms-form-compact-height, 32px);
  cursor: pointer;
  color: var(--vp-c-text-2);

  /* 图标居中于按钮并维持搜索框两端相近的视觉留白。 */
  margin-inline-end: -8px;
}

.sidebar-tools__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.sidebar-tools__actions button {
  display: inline-flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding: 4px 6px;
  border: 1px solid var(--ms-border, var(--vp-c-divider));
  border-radius: var(--ms-form-radius, 8px);
  min-height: var(--ms-form-compact-height, 32px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 12px;
  white-space: nowrap;
  color: var(--vp-c-text-2);
  gap: 6px;
}

.sidebar-tools__actions button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

@media (hover: hover) {
  .sidebar-tools__clear:hover,
  .sidebar-tools__actions button:not(:disabled):hover {
    background: var(--vp-c-brand-soft);
    color: var(--vp-c-brand-1);
  }
}

.sidebar-tools__clear:focus-visible,
.sidebar-tools__actions button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.sidebar-tools__status {
  margin: 8px 2px 0;
  line-height: 1.6;
  font-size: 12px;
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

/* 按 VitePress 的固定导航 ID 限定筛选范围。撤除临时属性即可恢复原来的折叠状态。 */
:global([id="VPSidebarNav"] [data-ms-sidebar-filter-hidden]) {
  display: none !important;
}

:global([id="VPSidebarNav"][data-ms-sidebar-filtering] .VPSidebarItem[data-ms-sidebar-filter-branch] > .items) {
  display: block;
}

:global([id="VPSidebarNav"][data-ms-sidebar-filtering] .VPSidebarItem > .item > .caret) {
  display: none;
}

:global([id="VPSidebarNav"][data-ms-sidebar-filtering] .VPSidebarItem.collapsible:not(.is-link) > .item) {
  cursor: default;
}
</style>
