<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, withBase } from "vitepress";
import AttachmentTree from "./AttachmentTree.vue";
import UiIcon from "./UiIcon.vue";
import {
  defaultFile,
  flattenFiles,
  type AttachmentFile,
  type AttachmentNode
} from "./attachment-tree";

// 路径、源码和高亮 HTML 在构建时编码，浏览器只负责交互与媒体预览。
const props = defineProps<{
  path: string;
  source: string;
  markup: string;
  url: string;
  kind: "text" | "image" | "pdf" | "audio" | "video" | "file" | "directory";
  tree?: string;
  size: string;
}>();
// 目录中的文件资料已在构建时生成，切换文件无需跳转页面或再次读取接口。
const tree = computed<AttachmentNode[]>(() => JSON.parse(decodeURIComponent(props.tree ?? "%5B%5D")));
// 原始引用类型决定布局和下载目标；当前文件类型仅决定右侧预览内容。
const isDirectory = computed(() => props.kind === "directory");
const selectedPath = ref("");
// 手机默认展示代码，点击“文件目录”切换为全宽文件树；桌面始终保留双栏。
const mobileTreeOpen = ref(false);
const directoryToggle = ref<HTMLButtonElement>();
const files = computed(() => flattenFiles(tree.value));
const active = computed(() => files.value.find(file => file.path === selectedPath.value) ?? defaultFile(tree.value));
const kind = computed(() => active.value?.kind ?? props.kind);
const path = computed(() => active.value?.path ?? decodeURIComponent(props.path).replace(/^assets\//, ""));
const source = computed(() => active.value?.source ?? decodeURIComponent(props.source));
const markup = computed(() => active.value?.markup ?? decodeURIComponent(props.markup));
const url = computed(() => withBase(active.value?.url ?? decodeURIComponent(props.url)));
// 预览 URL 随选择变化；下载始终绑定文档中引用的原始文件或目录。
const downloadUrl = computed(() => withBase(decodeURIComponent(props.url)));
const downloadName = computed(() => {
  const name = decodeURIComponent(props.path).split("/").filter(Boolean).pop() ?? "attachments";
  return isDirectory.value ? `${name}.zip` : name;
});
const fileSize = computed(() => {
  const bytes = Number(active.value?.size ?? props.size);
  return bytes < 1024 ? `${bytes} B` : bytes < 1048576
    ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
});
const failed = ref(false);
const retryKey = ref(0);
const zoom = ref(1);
const rotation = ref(0);
const route = useRoute();
const visible = ref(false);
const dialog = ref<HTMLDialogElement>();
const trigger = ref<HTMLButtonElement>();
const copyLabel = ref("复制代码");
let previousOverflow = "";
let copyTimer: ReturnType<typeof setTimeout> | undefined;

/** 文件切换同时重置媒体状态；右侧容器按路径重建，滚动位置也随之归零。 */
function selectFile(file: AttachmentFile) {
  selectedPath.value = file.path;
  // 手机选中文件后自动返回代码区，避免文件树长期占用有限屏幕宽度。
  if (mobileTreeOpen.value) {
    mobileTreeOpen.value = false;
    void nextTick(() => directoryToggle.value?.focus({ preventScroll: true }));
  }
  failed.value = false;
  zoom.value = 1;
  rotation.value = 0;
  copyLabel.value = "复制代码";
  clearTimeout(copyTimer);
}

// 原生模态 dialog 位于浏览器顶层，覆盖导航并自动限制焦点在弹层内。
// 锁定正文滚动，关闭时恢复，避免返回后丢失阅读位置。
async function open() {
  if (visible.value) return;
  mobileTreeOpen.value = false;
  selectedPath.value = defaultFile(tree.value)?.path ?? "";
  failed.value = false;
  zoom.value = 1;
  rotation.value = 0;
  previousOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  visible.value = true;
  await nextTick();
  if (visible.value) dialog.value?.showModal();
}

function close() {
  if (!visible.value) return;
  dialog.value?.close();
  visible.value = false;
  document.body.style.overflow = previousOverflow;
  copyLabel.value = "复制代码";
  clearTimeout(copyTimer);
  trigger.value?.focus({ preventScroll: true });
}

/** 等待剪贴板操作期间可能已经切换文件或关闭弹层，因此只更新原文件的反馈。 */
async function copy() {
  const copiedPath = path.value;
  let result: string;
  try {
    await navigator.clipboard.writeText(source.value);
    result = "已复制";
  } catch {
    result = "复制失败";
  }
  if (!visible.value || path.value !== copiedPath) return;
  copyLabel.value = result;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copyLabel.value = "复制代码";
  }, 2500);
}

// 切换路由或销毁组件时也恢复正文状态，避免残留滚动锁。
watch(() => route.path, close);
onBeforeUnmount(close);
</script>

<template>
  <button ref="trigger" type="button" class="source-preview-link" @click="open"><slot /></button>
  <Teleport to="body">
    <dialog
      v-if="visible"
      ref="dialog"
      class="source-preview"
      aria-modal="true"
      :aria-label="`附件预览：${path}`"
      @cancel.prevent="close"
    >
      <header class="source-preview__toolbar">
        <button type="button" autofocus title="返回原文（Esc）" @click="close">
          <UiIcon name="arrow" :size="16" class="source-preview__back-icon" /> 返回
        </button>
        <button
          v-if="isDirectory"
          ref="directoryToggle"
          type="button"
          class="source-preview__directory-toggle"
          :aria-expanded="mobileTreeOpen"
          @click="mobileTreeOpen = !mobileTreeOpen"
        >{{ mobileTreeOpen ? '查看文件' : '文件目录' }}</button>
        <span class="source-preview__path" :title="path" tabindex="0">{{ path }}</span>
        <button v-if="kind === 'text'" type="button" aria-live="polite" @click="copy">{{ copyLabel }}</button>
        <a :href="downloadUrl" :download="downloadName">{{ isDirectory ? '下载整个目录' : '下载' }}</a>
      </header>
      <div class="source-preview__body" :class="{ 'is-tree-open': mobileTreeOpen }">
        <nav v-if="isDirectory" class="source-preview__sidebar" aria-label="附件文件目录">
          <p class="source-preview__directory">{{ decodeURIComponent(props.path) }}/</p>
          <AttachmentTree :nodes="tree" :selected="active?.path" @select="selectFile" />
        </nav>
        <main :key="path" class="source-preview__content">
          <!-- 源码仅使用构建时 Shiki 转义后的 HTML，HTML 附件也按代码显示。 -->
          <div v-if="kind === 'text'" class="source-preview__code" tabindex="0" v-html="markup" />
          <div v-else-if="failed" class="source-preview__message" role="alert">
            <p>无法预览此文件，可以重试或下载后查看。</p>
            <button type="button" @click="failed = false; retryKey++">重试</button>
          </div>
          <!-- 媒体始终使用当前所选文件 URL；顶部下载则使用原始引用目标。 -->
          <template v-else-if="kind === 'image'">
            <div class="source-preview__image-tools" aria-label="图片操作">
              <button type="button" class="source-preview__zoom-button" aria-label="缩小" :disabled="zoom <= 0.2" @click="zoom = Math.max(0.2, zoom - 0.2)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
              </button>
              <span class="source-preview__zoom-value">{{ Math.round(zoom * 100) }}%</span>
              <button type="button" class="source-preview__zoom-button" aria-label="放大" :disabled="zoom >= 5" @click="zoom = Math.min(5, zoom + 0.2)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
              </button>
              <button type="button" @click="rotation -= 90">向左旋转</button>
              <button type="button" @click="rotation += 90">向右旋转</button>
              <button type="button" @click="zoom = 1; rotation = 0">重置</button>
            </div>
            <div class="source-preview__image-stage">
              <img :key="retryKey" :src="url" :alt="path" :style="{ width: `${zoom * 100}%`, transform: `rotate(${rotation}deg)` }" @error="failed = true">
            </div>
          </template>
          <!-- PDF 在独立 iframe 内交给浏览器阅读器处理；始终提供下载作为兼容入口。 -->
          <iframe v-else-if="kind === 'pdf'" :key="retryKey" class="source-preview__pdf" :src="url" :title="path" @error="failed = true" />
          <div v-else-if="kind === 'audio' || kind === 'video'" class="source-preview__media">
            <audio v-if="kind === 'audio'" :key="`audio-${retryKey}`" :src="url" controls preload="metadata" @error="failed = true" />
            <video v-else :key="`video-${retryKey}`" :src="url" controls playsinline preload="metadata" @error="failed = true" />
          </div>
          <div v-else-if="kind === 'directory'" class="source-preview__message">
            <p>此目录中暂无可预览的文件。</p>
          </div>
          <div v-else class="source-preview__message">
            <p>{{ path }}</p>
            <p>文件大小：{{ fileSize }}</p>
            <p>此格式暂不支持在线预览，请点击顶部“下载”后查看。</p>
          </div>
        </main>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.source-preview-link {
  display: inline;
  padding: 0;
  border: 0;
  color: var(--vp-c-brand-1);
  font: inherit;
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.source-preview-link::before {
  display: inline-block;
  width: 0.9em;
  height: 0.9em;
  margin-right: 0.25em;
  vertical-align: -0.08em;
  background: currentColor;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5'/%3E%3C/svg%3E") center / contain no-repeat;
  content: "";
}
/* 图片附件已自带可视预览，不应在图片上方重复显示文件链接图标。 */
.source-preview-link:has(> img) {
  display: inline-block;
  max-width: 100%;
  vertical-align: middle;
  cursor: zoom-in;
}
.source-preview-link:has(> img)::before { display: none; }
.source-preview-link:hover {
  color: var(--vp-c-brand-2);
}
.source-preview-link:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 3px;
  border-radius: 2px;
}
.source-preview {
  position: fixed;
  inset: 0;
  width: 100%;
  max-width: none;
  height: 100%;
  height: 100dvh;
  max-height: none;
  margin: 0;
  /* iOS 等设备的安全区域保留给系统状态栏和底部手势条。 */
  box-sizing: border-box;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  overflow: hidden;
  border: 0;
  color: var(--vp-c-text-1);
  background: var(--ms-surface);
}
.source-preview[open] {
  display: flex;
  flex-direction: column;
}
.source-preview::backdrop {
  background: var(--ms-surface);
}
.source-preview__toolbar {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--ms-border);
  background: var(--ms-surface-muted);
}
.source-preview__toolbar button,
.source-preview__toolbar a {
  display: inline-flex;
  flex-shrink: 0;
  min-height: var(--ms-form-height, 44px);
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid var(--ms-border);
  border-radius: var(--ms-form-radius, 8px);
  font: inherit;
  font-size: var(--ms-font-caption);
  line-height: var(--ms-form-line-height, 20px);
  color: var(--vp-c-text-1);
  background: var(--ms-surface);
  cursor: pointer;
  text-decoration: none;
  white-space: nowrap;
  transition: background-color var(--ms-motion-fast) ease, border-color var(--ms-motion-fast) ease;
}
.source-preview__back-icon {
  flex: none;
  transform: rotate(180deg);
}
.source-preview__path {
  flex: 1;
  min-width: 0;
  /* 路径可换行，超长时在两行内滚动，保证正文预览仍有足够的空间。 */
  max-height: 3.2em;
  overflow: auto;
  overflow-wrap: anywhere;
  scrollbar-width: thin;
  text-align: center;
  color: var(--vp-c-text-2);
  font-family: var(--vp-font-family-mono);
  font-size: 13px;
  line-height: 1.6;
}
/* 桌面双栏独立滚动；min-width: 0 防止代码长行撑开整个弹层。 */
.source-preview__toolbar .source-preview__directory-toggle {
  display: none;
}
.source-preview__body {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.source-preview__sidebar {
  flex: 0 0 260px;
  min-width: 0;
  overflow: auto;
  padding: 16px 12px;
  border-right: 1px solid var(--ms-border);
  background: var(--ms-surface-muted);
}
.source-preview__directory {
  margin: 0 0 12px;
  font-size: 13px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.source-preview__content {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.source-preview__code {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.source-preview__code :deep(pre) {
  min-width: 100%;
  min-height: 100%;
  width: max-content;
  margin: 0;
  padding: 24px;
  font-family: var(--vp-font-family-mono);
  font-size: 14px;
  line-height: 1.7;
  tab-size: 2;
}
/* scoped 选择器只给预览容器添加作用域属性，避免 :global(.dark) 吞掉后续选择器。 */
.dark .source-preview__code :deep(.shiki),
.dark .source-preview__code :deep(.shiki span) {
  color: var(--shiki-dark) !important;
  background-color: var(--shiki-dark-bg) !important;
}
.source-preview__pdf {
  flex: 1;
  width: 100%;
  min-height: 0;
  border: 0;
  background: var(--ms-surface-muted);
}
.source-preview__message, .source-preview__media {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  justify-content: safe center;
  gap: 16px;
  padding: 24px;
  text-align: center;
  overflow-wrap: anywhere;
}
.source-preview__message > * { min-width: 0; max-width: 100%; flex-shrink: 0; }
.source-preview__media video {
  max-width: 100%;
  max-height: 100%;
}
.source-preview__media audio {
  width: min(100%, 600px);
}
.source-preview__message button, .source-preview__image-tools button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--ms-form-height, 44px);
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid var(--ms-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--ms-surface);
  color: var(--vp-c-text-1);
  font-size: var(--ms-font-caption);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  transition: background-color var(--ms-motion-fast) ease, border-color var(--ms-motion-fast) ease;
}
.source-preview__image-tools button:disabled {
  opacity: .5;
  cursor: not-allowed;
}
.source-preview__image-tools .source-preview__zoom-button {
  min-width: var(--ms-form-height, 44px);
  padding-inline: 0;
}
.source-preview__zoom-value {
  min-width: 48px;
  font-variant-numeric: tabular-nums;
  text-align: center;
  font-size: var(--ms-font-caption);
}
.source-preview__image-tools {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 8px;
  padding: 12px;
  border-bottom: 1px solid var(--ms-border);
  background: var(--ms-surface-muted);
}
.source-preview__image-stage {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 24px;
}
.source-preview__image-stage img {
  display: block;
  max-width: none;
  height: auto;
  margin: auto;
}
@media (hover: hover) {
  .source-preview__toolbar :is(button, a):hover,
  .source-preview__image-tools button:hover:not(:disabled),
  .source-preview__message button:hover {
    border-color: var(--vp-c-brand-1);
    background: var(--vp-c-brand-soft);
  }
}

.source-preview :is(button, a, [tabindex]):focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
}

@media (max-width: 640px) {
  /* 手机分两行工具栏，路径独占第二行；操作按钮可换行，不挤压文件内容。 */
  .source-preview__toolbar {
    flex-wrap: wrap;
    gap: 8px;
    padding: 8px 12px;
  }
  .source-preview__toolbar button,
  .source-preview__toolbar a {
    min-height: var(--ms-form-height, 44px);
    padding: 8px;
    font-size: 13px;
    display: inline-flex;
    align-items: center;
  }
  .source-preview__toolbar .source-preview__directory-toggle {
    display: inline-flex;
  }
  .source-preview__path {
    order: 1;
    flex: 1 0 100%;
    text-align: left;
  }
  /* 文件树和代码区交替占满宽度。CSS 媒体查询负责布局，避免 SSR/客户端宽度不一致。 */
  .source-preview__sidebar {
    display: none;
    flex: 1 1 100%;
    border-right: 0;
    padding: 12px;
  }
  .source-preview__body.is-tree-open .source-preview__sidebar {
    display: block;
  }
  .source-preview__body.is-tree-open .source-preview__content {
    display: none;
  }
  .source-preview__code :deep(pre) {
    padding: 16px;
    font-size: 13px;
  }
}
/* 桌面预览保留独立工作区，窄屏继续使用全屏布局。 */
@media (min-width: 960px) {
  .source-preview {
    width: min(1440px, calc(100vw - 80px));
    height: calc(100dvh - 80px);
    max-height: 1040px;
    margin: auto;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--ms-border);
    border-radius: var(--ms-radius-lg);
    background: var(--ms-surface);
    box-shadow: var(--ms-shadow-dialog);
  }

  .source-preview::backdrop {
    background: var(--ms-backdrop);
  }

  .source-preview__toolbar {
    min-height: 64px;
    padding: 12px 20px;
    border-color: var(--ms-border);
    background: var(--ms-surface-muted);
  }

  .source-preview__path {
    margin: 0 4px;
  }

  .source-preview__sidebar {
    flex-basis: 280px;
    padding: 20px 16px;
    border-color: var(--ms-border);
    background: var(--ms-surface-muted);
  }

  .source-preview__sidebar,
  .source-preview__code,
  .source-preview__image-stage {
    scrollbar-width: thin;
    scrollbar-color: var(--ms-border) transparent;
  }

  .source-preview__image-tools {
    border-color: var(--ms-border);
    background: var(--ms-surface-muted);
  }
}

@media (prefers-reduced-motion: reduce) {
  .source-preview :is(button, a) {
    transition: none;
  }
}
</style>
