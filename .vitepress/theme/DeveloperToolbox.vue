<script setup lang="ts">

/** 管理开发者工具的普通与独立展示、工作区切换、地址恢复和全屏状态。 */
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  watch
} from "vue";

import {
  useRoute
} from "vitepress";

import ApiWorkspace from "./toolbox/api/index.vue";
import ColorWorkspace from "./toolbox/color/index.vue";
import CommonTools from "./toolbox/common/index.vue";
import {
  provideToolFeedback
} from "./toolbox/composables/useToolFeedback.ts";
import {
  useToolFullscreen
} from "./toolbox/composables/useToolFullscreen.ts";
import {
  tools
} from "./toolbox/config/tools.ts";
import DateWorkspace from "./toolbox/date/index.vue";
import DiffWorkspace from "./toolbox/diff/index.vue";
import EncodingWorkspace from "./toolbox/encoding/index.vue";
import JsonWorkspace from "./toolbox/json/index.vue";
import MarkdownWorkspace from "./toolbox/markdown/index.vue";
import ObjectCountWorkspace from "./toolbox/object-count/index.vue";
import RegexWorkspace from "./toolbox/regex/index.vue";
import {
  readToolRoute,
  readToolView,
  writeToolRoute
} from "./toolbox/utils/tool-route.ts";
import type {
  TToolId,
  TCommonToolId,
  TEncodingToolId
} from "./toolbox/utils/tool-route.ts";

import "./toolbox/styles/workspace.css";

// 服务端和首次客户端渲染统一使用默认标签，挂载后再恢复地址状态，避免水合不一致。
const active = ref<TToolId>("json");

const standalone = ref(false);

const pageRoute = useRoute();

const commonSubtool = ref<TCommonToolId>("ip");

const encodingSubtool = ref<TEncodingToolId>("encode");

const visitedTools = ref(new Set<TToolId>([
  active.value
]));

const currentTool = computed(() => {
  return tools.find(tool => {
    return tool.id === active.value;
  }) ?? tools[0];
});

const mounted = ref(false);

const {
  notice, clipboardNotice, copyText, show, resetFeedback
} = provideToolFeedback();

const {
  panel, canFullscreen, fullscreen, viewportFullscreen, pageFullscreen,
  fullscreenPending, fullscreenMenuOpen, fullscreenMenu, fullscreenButton,
  toggleFullscreenMenu, chooseFullscreen
} = useToolFullscreen(active, standalone, message => {
  show("error", message);
});

watch(active, resetFeedback);
onMounted(() => {
  mounted.value = true;
  restoreToolRoute();
  window.addEventListener("popstate", restoreToolRoute);
});
onBeforeUnmount(() => {
  mounted.value = false;
  document.documentElement.classList.remove("ms-toolbox-standalone");
  window.removeEventListener("popstate", restoreToolRoute);
});

// VitePress 站内跳转仅修改查询参数时不会触发 popstate。
watch(() => {
  return pageRoute.query;
}, restoreToolRoute);

/**
 * 点击卡片和恢复地址时都按需挂载工作区，切换后保留内存中的输入与结果。
 * @param id 要显示的工具标识。
 * @returns {void} 无返回值
 */
function activateTool(id: TToolId): void {
  visitedTools.value.add(id);
  active.value = id;
}

/**
 * 处理用户选择并同步工具地址。
 * @param id 用户点击的工具标识。
 * @returns {void} 无返回值
 */
function chooseTool(id: TToolId): void {
  activateTool(id);
  updateToolRoute();
}

/**
 * 仅替换工具与子工具参数，保留历史状态和页面位置。
 * @returns {void} 无返回值
 */
function updateToolRoute(): void {
  if (!mounted.value) {
    return;
  }

  const subtool = active.value === "encoding" ? encodingSubtool : commonSubtool;

  try {
    const next = writeToolRoute(window.location.href, active.value, subtool.value);

    if (next !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.replaceState(window.history.state, "", next);
    }
  } catch { /* 地址写入失败不应影响本地工具和正在编辑的内容。 */ }
}

/**
 * 客户端挂载后从地址恢复展示模式和工作区，仅替换旧版接口调用链接。
 * @returns {void} 无返回值
 */
function restoreToolRoute(): void {
  if (!mounted.value) {
    return;
  }

  const route = readToolRoute(window.location.href);

  standalone.value = readToolView(window.location.search) === "standalone";
  document.documentElement.classList.toggle("ms-toolbox-standalone", standalone.value);

  if (route.tool === "encoding") {
    encodingSubtool.value = route.subtool;
  } else if (route.tool === "common") {
    commonSubtool.value = route.subtool;
  }

  activateTool(route.tool);

  if (route.tool === "api" && new URLSearchParams(window.location.search).get("tool") === "common") {
    updateToolRoute();
  }
}

/**
 * 切换子标签并同步地址。
 * @param id 目标子标签。
 * @returns {void} 无返回值
 */
function chooseEncodingSubtool(id: TEncodingToolId): void {
  encodingSubtool.value = id;
  updateToolRoute();
  resetFeedback();
}

/**
 * 切换子标签并同步地址。
 * @param id 目标子标签。
 * @returns {void} 无返回值
 */
function chooseCommonSubtool(id: TCommonToolId): void {
  commonSubtool.value = id;
  resetFeedback();
  updateToolRoute();
}
</script>

<template>
  <main
    class="developer-toolbox"
    :class="{ 'is-standalone': standalone }"
    :aria-labelledby="standalone ? 'toolbox-panel-title' : 'developer-toolbox-title'"
  >
    <header
      v-if="!standalone"
      class="toolbox-intro"
      :inert="pageFullscreen"
    >
      <div class="toolbox-eyebrow">
        <span class="toolbox-dot"></span> DEVELOPER UTILITIES
      </div>
      <h1 id="developer-toolbox-title">
        开发者工具箱
      </h1>
      <p>常用文本、数据和前端开发工具集中于此。无需登录，大部分工具在浏览器中本地处理；IP、DNS 查询和接口调用仅在主动发起时联网。</p>
    </header>

    <nav
      v-if="!standalone"
      class="toolbox-nav"
      :inert="pageFullscreen"
      aria-label="选择开发工具"
    >
      <button
        v-for="tool in tools"
        :key="tool.id"
        type="button"
        class="toolbox-nav-card"
        :aria-pressed="active === tool.id"
        @click="chooseTool(tool.id)"
      >
        <span class="toolbox-nav-icon">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path :d="tool.icon" />
          </svg>
        </span>
        <span class="toolbox-nav-copy">
          <strong>{{ tool.name }}</strong><span>{{ tool.description }}</span>
        </span>
      </button>
    </nav>

    <section
      ref="panel"
      class="toolbox-panel"
      :class="{
        'is-markdown': active === 'markdown',
        'can-fullscreen': canFullscreen,
        'is-fullscreen': fullscreen,
        'is-viewport-fullscreen': viewportFullscreen,
        'is-page-fullscreen': pageFullscreen
      }"
      :aria-label="currentTool.name"
      :role="viewportFullscreen ? 'dialog' : undefined"
      :aria-modal="viewportFullscreen ? true : undefined"
    >
      <header
        class="toolbox-panel-header"
        :class="{ 'is-object-count': active === 'object-count' }"
      >
        <div>
          <h2 id="toolbox-panel-title">
            {{ currentTool.name }}
          </h2><p>{{ currentTool.description }}</p>
        </div>
        <div class="toolbox-panel-actions">
          <div
            v-if="canFullscreen"
            ref="fullscreenMenu"
            class="toolbox-fullscreen-menu"
          >
            <button
              ref="fullscreenButton"
              type="button"
              class="toolbox-btn small toolbox-fullscreen-btn"
              :disabled="fullscreenPending"
              :aria-pressed="fullscreen ? true : undefined"
              :aria-expanded="!fullscreen ? fullscreenMenuOpen : undefined"
              :aria-controls="!fullscreen ? 'toolbox-fullscreen-options' : undefined"
              :aria-label="fullscreen ? '退出全屏' : '全屏选项'"
              :title="fullscreen ? '退出全屏（Esc）' : '选择全屏模式'"
              @click="toggleFullscreenMenu"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path
                  v-if="fullscreen"
                  d="M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4"
                />
                <path
                  v-else
                  d="M9 4H4v5m11-5h5v5m0 6v5h-5M4 15v5h5"
                />
              </svg>
              {{ fullscreen ? '退出全屏' : '全屏' }}
              <svg
                v-if="!fullscreen"
                width="12"
                height="12"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m1 4 5 5 5-5" />
              </svg>
            </button>
            <div
              v-show="fullscreenMenuOpen && !fullscreen"
              id="toolbox-fullscreen-options"
              class="toolbox-fullscreen-options"
              role="group"
              aria-label="全屏模式"
            >
              <button
                type="button"
                @click="chooseFullscreen('page')"
              >
                <strong>页面全屏</strong><span>{{ standalone ? '铺满当前页面' : '保留网站顶部导航' }}</span>
              </button>
              <button
                type="button"
                @click="chooseFullscreen('browser')"
              >
                <strong>浏览器全屏</strong><span>铺满整个屏幕</span>
              </button>
            </div>
          </div>
          <span
            v-if="active !== 'api' && (active !== 'common' || commonSubtool === 'text')"
            class="toolbox-local"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              aria-hidden="true"
            >
              <rect
                x="5"
                y="11"
                width="14"
                height="10"
                rx="2"
              /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>本地处理
          </span>
          <span
            v-else
            class="toolbox-local"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="12"
                r="9"
              /><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z" />
            </svg>按需联网
          </span>
        </div>
      </header>

      <JsonWorkspace
        v-if="visitedTools.has('json')"
        v-show="active === 'json'"
        :fullscreen="fullscreen && active === 'json'"
      />
      <DateWorkspace
        v-if="visitedTools.has('date')"
        v-show="active === 'date'"
      />
      <ColorWorkspace
        v-if="visitedTools.has('color')"
        v-show="active === 'color'"
      />
      <EncodingWorkspace
        v-if="visitedTools.has('encoding')"
        v-show="active === 'encoding'"
        :subtool="encodingSubtool"
        @change="chooseEncodingSubtool"
      />
      <RegexWorkspace
        v-if="visitedTools.has('regex')"
        v-show="active === 'regex'"
        :active="active === 'regex'"
      />
      <MarkdownWorkspace
        v-if="visitedTools.has('markdown')"
        v-show="active === 'markdown'"
        :active="active === 'markdown'"
        :fullscreen="fullscreen && active === 'markdown'"
        @copy="copyText"
      />
      <DiffWorkspace
        v-if="visitedTools.has('diff')"
        v-show="active === 'diff'"
        :active="active === 'diff'"
        :fullscreen="fullscreen && active === 'diff'"
      />
      <CommonTools
        v-if="visitedTools.has('common')"
        v-show="active === 'common'"
        :fullscreen="fullscreen && active === 'common'"
        :subtool="commonSubtool"
        @copy="copyText"
        @change="chooseCommonSubtool"
      />
      <ApiWorkspace
        v-if="visitedTools.has('api')"
        v-show="active === 'api'"
        @copy="copyText"
      />
      <ObjectCountWorkspace
        v-if="visitedTools.has('object-count')"
        v-show="active === 'object-count'"
      />

      <div
        v-if="notice"
        class="toolbox-notice"
        :class="notice.kind"
        :role="notice.kind === 'error' ? 'alert' : 'status'"
      >
        {{ notice.text }}
      </div>
      <div
        v-if="clipboardNotice"
        class="toolbox-notice"
        :class="clipboardNotice.kind"
        :role="clipboardNotice.kind === 'error' ? 'alert' : 'status'"
      >
        {{ clipboardNotice.text }}
      </div>
    </section>
    <footer
      v-if="!standalone"
      class="toolbox-footer"
      :inert="pageFullscreen"
    >
      除主动发起的网络查询和接口调用外，工具均在浏览器内完成运算，不上传输入内容。Markdown 文件和图片计数历史保存在当前浏览器中，清理浏览器数据会删除这些记录。其他工具的输入和转换结果刷新后清除。
    </footer>
  </main>
</template>

<style scoped>
.developer-toolbox {
  --tool-surface: var(--ms-surface, var(--vp-c-bg));
  --tool-muted: var(--ms-surface-muted, var(--vp-c-bg-soft));
  --tool-border: var(--ms-border, var(--vp-c-divider));

  margin: 0 auto;
  padding: 56px 32px 72px;
  width: 100%;
  max-width: 1200px;
  color: var(--vp-c-text-1);
}

/* 隐藏工具页外层的导航和页脚，保留原工作区实例及其编辑状态。 */
:global(html.ms-toolbox-standalone .ms-developer-tools-page > :not(.VPContent)) {
  display: none;
}

:global(html.ms-toolbox-standalone .ms-developer-tools-page > .VPContent) {
  margin: 0;
  padding: 0;
}

:global(html.ms-toolbox-standalone .ms-developer-tools-page .developer-toolbox:not(.is-standalone)) {
  visibility: hidden;
}

.developer-toolbox.is-standalone {
  padding: clamp(8px, 2vw, 24px);
}

.is-standalone .toolbox-panel.is-page-fullscreen {
  inset: 0;
}

.toolbox-intro {
  margin-bottom: 30px;
}

.toolbox-eyebrow {
  display: flex;
  align-items: center;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: var(--vp-c-brand-1);
  gap: 8px;
}

.toolbox-dot {
  border-radius: 50%;
  background: var(--vp-c-brand-1);
  width: 8px;
  height: 8px;
}

.toolbox-intro h1 {
  margin: 12px 0 8px;
  line-height: 1.25;
  font-size: clamp(29px, 4vw, 42px);
  font-weight: 700;
  letter-spacing: -0.035em;
  color: var(--vp-c-text-1);
}

.toolbox-intro p,
.toolbox-panel-header p {
  line-height: 1.7;
  font-size: 14px;
  color: var(--vp-c-text-2);
}

.toolbox-nav {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 28px;
}

.toolbox-nav-card {
  display: flex;
  align-items: center;
  padding: 16px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-radius-md, 12px);
  background: var(--tool-surface);
  width: 100%;
  min-width: 0;
  cursor: pointer;
  text-align: left;
  transition:
    border-color 150ms,
    background-color 150ms;
  gap: 12px;
}

.toolbox-nav-card:hover {
  border-color: var(--vp-c-brand-1);
}

.toolbox-nav-card[aria-pressed="true"] {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.toolbox-nav-icon {
  display: grid;
  flex: 0 0 44px;
  border-radius: 8px;
  background: var(--vp-c-brand-soft);
  height: 44px;
  color: var(--vp-c-brand-1);
  place-items: center;
}

.toolbox-nav-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.toolbox-nav-copy strong {
  font-size: 15px;
  font-weight: 650;
}

.toolbox-nav-copy span {
  line-height: 1.5;
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.toolbox-panel {
  padding: 26px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-radius-lg, 16px);
  background: var(--tool-surface);
  min-width: 0;
}

.toolbox-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 22px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--tool-border);
  gap: 12px;
}

.toolbox-panel-header h2 {
  margin: 0 0 5px;
  line-height: 1.35;
  font-size: 22px;
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.toolbox-panel-actions {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.toolbox-panel-header > div:first-child {
  min-width: 0;
}

.toolbox-fullscreen-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.toolbox-fullscreen-btn:is([aria-pressed="true"], [aria-expanded="true"]) {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

/* 两个全屏选项共用一个操作入口，窄屏下也不会挤压工具标题。 */
.toolbox-fullscreen-menu {
  flex: none;
  position: relative;
}

.toolbox-fullscreen-options {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 5;
  padding: 6px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-radius-md);
  box-shadow: var(--ms-shadow-popover);
  background: var(--tool-surface);
  min-width: 188px;
  max-width: calc(100vw - 48px);
}

.toolbox-fullscreen-options button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  padding: 8px var(--ms-form-padding);
  border-radius: var(--ms-form-radius);
  width: 100%;
  min-height: var(--ms-form-height);
  cursor: pointer;
  text-align: left;
}

.toolbox-fullscreen-options button strong {
  line-height: var(--ms-form-line-height);
  font-size: 13px;
  font-weight: 600;
}

.toolbox-fullscreen-options button span {
  line-height: 18px;
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.toolbox-fullscreen-options button:hover {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.toolbox-fullscreen-options button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
}

.toolbox-local {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 5px 12px;
  border: 1px solid transparent;
  border-radius: 99px;
  box-sizing: border-box;
  background: var(--tool-muted);
  min-height: var(--ms-form-compact-height);
  line-height: var(--ms-form-line-height);
  font-size: 12px;
  white-space: nowrap;
  color: var(--vp-c-text-2);
  gap: 6px;
}

.toolbox-panel:is(.is-fullscreen, :fullscreen) {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: clamp(16px, 2.2vw, 32px);
  border: 0;
  border-radius: 0;
  background: var(--tool-surface);
  width: 100%;
  height: 100vh;
  height: 100dvh;
  overflow: auto;
  overscroll-behavior: contain;
}

.toolbox-panel.is-viewport-fullscreen {
  position: fixed;
  z-index: 1000;
  inset: 0;
}

/* 页面全屏只占据顶部网站导航以下的区域；导航及其菜单仍可操作。 */
.toolbox-panel.is-page-fullscreen {
  position: fixed;
  z-index: calc(var(--vp-z-index-nav, 30) - 1);
  inset: calc(var(--vp-nav-height, 64px) + var(--vp-layout-top-height, 0px)) 0 0;
  height: auto;
}

:global(html.ms-toolbox-page-fullscreen .VPNav) {
  position: fixed;
}

.toolbox-panel:fullscreen::backdrop {
  background: var(--tool-surface);
}

.toolbox-panel.is-fullscreen .toolbox-panel-header {
  flex: none;
  position: sticky;
  top: 0;
  z-index: 2;
  margin-bottom: 16px;
  padding-top: 4px;
  padding-bottom: 12px;
  background: var(--tool-surface);
}

.toolbox-notice {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--tool-border);
  border-radius: 8px;
  line-height: 1.6;
  font-size: 13px;
  overflow-wrap: anywhere;
}

.toolbox-notice.success {
  border-color: transparent;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.toolbox-notice.error {
  border-color: transparent;
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
}

.toolbox-footer {
  margin-top: 18px;
  line-height: 1.6;
  font-size: 12px;
  text-align: center;
  color: var(--vp-c-text-2);
}

@media (min-width: 1040px) {
  .toolbox-nav {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  .toolbox-nav-card {
    padding: 12px;
    gap: 8px;
  }

  .toolbox-nav-icon {
    flex-basis: 34px;
    height: 34px;
  }

  .toolbox-nav-copy span {
    text-wrap: balance;
  }
}

@media (max-width: 900px) {
  .toolbox-nav {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .developer-toolbox {
    padding: 40px 24px 56px;
  }
}

@media (max-width: 640px) {
  .developer-toolbox {
    padding: 28px 16px 40px;
  }

  .toolbox-intro {
    margin-bottom: 22px;
  }

  .toolbox-nav {
    gap: 8px;
    margin-bottom: 18px;
  }

  .toolbox-nav-card {
    padding: 12px;
    gap: 8px;
  }

  .toolbox-nav-icon {
    flex-basis: 32px;
    height: 32px;
  }

  .toolbox-nav-icon svg {
    width: 18px;
    height: 18px;
  }

  .toolbox-nav-copy strong {
    font-size: 13px;
  }

  .toolbox-nav-copy span {
    font-size: 12px;
  }

  .toolbox-panel {
    padding: 16px;
  }

  .toolbox-panel-header {
    margin-bottom: 16px;
    padding-bottom: 16px;
  }

  .toolbox-panel-header {
    flex-wrap: wrap;
  }

  .toolbox-panel.can-fullscreen .toolbox-panel-actions {
    position: relative;
    margin-left: auto;
  }

  /* 窄屏以整组头部操作为锚点，避免菜单从前方按钮向左展开时超出视口。 */
  .toolbox-fullscreen-menu {
    position: static;
  }

  .toolbox-panel-header h2 {
    font-size: 20px;
  }

  .toolbox-local {
    min-height: var(--ms-form-height);
    font-size: 12px;
  }

  /* 计数页将本地处理标识与标题并排，说明文字独占下一行。 */
  .toolbox-panel-header.is-object-count {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 4px 8px;
  }

  .toolbox-panel-header.is-object-count > div:first-child {
    display: contents;
  }

  .toolbox-panel-header.is-object-count h2 {
    margin: 0;
  }

  .toolbox-panel-header.is-object-count p {
    grid-column: 1 / -1;
  }

  .toolbox-panel-header.is-object-count .toolbox-panel-actions {
    grid-area: 1 / 2;
  }

  .toolbox-panel-header.is-object-count .toolbox-local {
    padding: 4px 8px;
    min-height: 30px;
  }
}

@media (max-width: 370px) {
  .toolbox-nav {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
