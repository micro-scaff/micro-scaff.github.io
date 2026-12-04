<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { onContentUpdated, useData, useRoute, withBase } from "vitepress";
import { findDocument, formatDocumentDate } from "./document-catalog";
import { useReadingState, type ReadingPreferences } from "./reading-state";
import { calculateReadingProgress, consumeResumeUrl, restoreReadingPosition } from "./reading-model";
import UiIcon from "./UiIcon.vue";
import UiSelect from "./UiSelect.vue";
import "./reading-tools.css";

const { site } = useData();
const route = useRoute();
const state = useReadingState();
const { preferences, hydrated } = state;
const doc = computed(() => findDocument(route.path, site.value.base));
const bookmarked = computed(() => !!doc.value && state.isBookmarked(doc.value.url));
const progress = ref(0);
const focusMode = ref(false);
const toolbar = ref<HTMLElement>();
const focusButton = ref<HTMLButtonElement>();
const floatingExit = ref(false);
const sharePanelOpen = ref(false);
const settingsPanelOpen = ref(false);
const selectedHeading = ref("");
const headings = ref<{ id: string; title: string }[]>([]);
const headingOptions = computed(() => headings.value.map(heading => ({ value: heading.id, label: heading.title })));
const feedback = ref("");
const fontSizeChoices: Array<{ value: ReadingPreferences["fontSize"]; label: string }> = [
  { value: "small", label: "小" }, { value: "normal", label: "标准" }, { value: "large", label: "大" },
];
const lineHeightChoices: Array<{ value: ReadingPreferences["lineHeight"]; label: string }> = [
  { value: "compact", label: "紧凑" }, { value: "normal", label: "标准" }, { value: "loose", label: "宽松" },
];

let mounted = false;
let activeUrl: string | undefined;
let article: HTMLElement | null = null;
let observer: ResizeObserver | undefined;
let visitFrame: number | undefined;
let secondFrame: number | undefined;
let measureFrame: number | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let feedbackTimer: ReturnType<typeof setTimeout> | undefined;
let pendingPosition: { url: string; progress: number; scrollY: number } | undefined;
let requestedScroll = false;
let waitingForPage = false;

function cancelFrame(frame: number | undefined) {
  if (frame !== undefined) cancelAnimationFrame(frame);
}

function flushPosition() {
  clearTimeout(saveTimer);
  if (!pendingPosition) return;
  const position = pendingPosition;
  pendingPosition = undefined;
  state.recordPosition(position.url, position.progress, position.scrollY);
}

function persistCurrentPosition() {
  if (requestedScroll && activeUrl === doc.value?.url) measure();
  flushPosition();
}

function viewportHeaderHeight() {
  // VitePress 在手机和平板有独立页内导航，请勿把它算入有效阅读视窗。
  const nav = document.querySelector<HTMLElement>(".VPNavBar");
  const local = document.querySelector<HTMLElement>(".VPLocalNav");
  const visibleBottom = (el: HTMLElement | null) => {
    if (!el || !el.getClientRects().length) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(window.innerHeight, rect.bottom));
  };
  return Math.max(visibleBottom(nav), visibleBottom(local));
}

function measure() {
  if (!article || !activeUrl || waitingForPage) return;
  const rect = article.getBoundingClientRect();
  const header = viewportHeaderHeight();
  progress.value = calculateReadingProgress(rect.top, rect.height, header, innerHeight);
  floatingExit.value = focusMode.value && !!toolbar.value && toolbar.value.getBoundingClientRect().bottom < header;
  if (!requestedScroll) return;
  requestedScroll = false;
  pendingPosition = { url: activeUrl, progress: progress.value, scrollY: window.scrollY };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushPosition, 350);
}

function queueMeasure(scrolled = false) {
  if (waitingForPage) return;
  requestedScroll ||= scrolled;
  if (measureFrame !== undefined) return;
  measureFrame = requestAnimationFrame(() => {
    measureFrame = undefined;
    measure();
  });
}

function onScroll() {
  queueMeasure(true);
}

function onResize() {
  queueMeasure();
}

function collectHeadings() {
  if (!article) return;
  headings.value = Array.from(article.querySelectorAll<HTMLElement>("h2[id], h3[id], h4[id], h5[id], h6[id]"))
    .map(heading => {
      // VitePress 在标题里嵌了 # 锚点，去除这个装饰字符。
      const title = heading.textContent?.trim().replace(/\s*#\s*$/, "").replace(/^#\s*/, "") || heading.id;
      return { id: heading.id, title };
    });
  if (!headings.value.some(heading => heading.id === selectedHeading.value))
    selectedHeading.value = headings.value[0]?.id || "";
}

function currentHeading() {
  const top = viewportHeaderHeight() + 40;
  let current = "";
  for (const { id } of headings.value) {
    const heading = document.getElementById(id);
    if (heading && heading.getBoundingClientRect().top <= top) current = id;
    else break;
  }
  return current || headings.value[0]?.id || "";
}

function refreshContent() {
  if (!mounted || !doc.value || activeUrl !== doc.value.url) return;
  const nextArticle = document.querySelector<HTMLElement>(".VPDoc .vp-doc");
  if (nextArticle !== article) {
    observer?.disconnect();
    article = nextArticle;
    if (article) observer?.observe(article);
  }
  collectHeadings();
  queueMeasure();
}

function clearFeedback() {
  clearTimeout(feedbackTimer);
  feedback.value = "";
}

function showFeedback(message: string) {
  clearTimeout(feedbackTimer);
  feedback.value = message;
  feedbackTimer = setTimeout(() => { feedback.value = ""; }, 2400);
}

function applyReadingSettings() {
  if (!mounted) return;
  const root = document.documentElement;
  if (doc.value) {
    root.dataset.msReadingFont = preferences.value.fontSize;
    root.dataset.msReadingLeading = preferences.value.lineHeight;
    root.toggleAttribute("data-ms-reading-focus", focusMode.value);
  } else {
    root.removeAttribute("data-ms-reading-font");
    root.removeAttribute("data-ms-reading-leading");
    root.removeAttribute("data-ms-reading-focus");
  }
  queueMeasure();
}

function resetReadingSettings() {
  const root = document.documentElement;
  root.removeAttribute("data-ms-reading-font");
  root.removeAttribute("data-ms-reading-leading");
  root.removeAttribute("data-ms-reading-focus");
}

function updatePreference<K extends keyof ReadingPreferences>(key: K, value: ReadingPreferences[K]) {
  state.setPreferences({ ...preferences.value, [key]: value });
}

function toggleFocus() {
  focusMode.value = !focusMode.value;
  applyReadingSettings();
  if (!focusMode.value) floatingExit.value = false;
}

function exitFocus() {
  // 焦点不能留在已经移除的浮动退出按钮；返回正文附近的标题或工具栏。
  focusMode.value = false;
  floatingExit.value = false;
  applyReadingSettings();
  void nextTick(() => {
    const heading = document.getElementById(currentHeading());
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    } else {
      focusButton.value?.focus({ preventScroll: true });
    }
  });
}

function toggleBookmark() {
  if (!doc.value) return;
  showFeedback(state.toggleBookmark(doc.value.url) ? "已添加到收藏" : "已取消收藏");
}

function openShare() {
  sharePanelOpen.value = !sharePanelOpen.value;
  settingsPanelOpen.value = false;
  if (sharePanelOpen.value) selectedHeading.value = currentHeading();
}

function openSettings() {
  settingsPanelOpen.value = !settingsPanelOpen.value;
  sharePanelOpen.value = false;
}

async function copyLink(section = false) {
  const target = doc.value;
  if (!target) return;
  const url = new URL(withBase(target.url), location.origin);
  if (section && selectedHeading.value) url.hash = selectedHeading.value;
  try {
    await navigator.clipboard.writeText(url.href);
    if (doc.value?.url === target.url) showFeedback(section ? "章节链接已复制" : "文档链接已复制");
  } catch {
    if (doc.value?.url === target.url) showFeedback("复制失败，请检查浏览器剪贴板权限");
  }
}

function consumeResumeRequest() {
  const request = consumeResumeUrl(location.href);
  if (!request.marked) return false;
  // 去掉一次性标记，刷新或普通返回时不会再次触发显式续读。
  history.replaceState(history.state, "", request.href);
  return request.shouldResume;
}

function cancelVisit() {
  cancelFrame(visitFrame);
  cancelFrame(secondFrame);
  cancelFrame(measureFrame);
  visitFrame = secondFrame = measureFrame = undefined;
  requestedScroll = false;
  flushPosition();
  observer?.disconnect();
  article = null;
  waitingForPage = true;
}

/** 路由内容和主题自身的滚动定位完成后，才允许写入新文章的阅读记录。 */
function queueVisit() {
  if (!mounted) return;
  const target = doc.value;
  const routeChanged = activeUrl !== target?.url;
  if (routeChanged) {
    focusMode.value = false;
    floatingExit.value = false;
    settingsPanelOpen.value = sharePanelOpen.value = false;
    clearFeedback();
    progress.value = 0;
  }
  cancelVisit();
  activeUrl = target?.url;
  applyReadingSettings();
  if (!target) {
    waitingForPage = false;
    return;
  }
  void nextTick(() => {
    if (!mounted || doc.value?.url !== target.url) return;
    cancelFrame(visitFrame);
    cancelFrame(secondFrame);
    visitFrame = requestAnimationFrame(() => {
      visitFrame = undefined;
      secondFrame = requestAnimationFrame(() => {
        secondFrame = undefined;
        if (!mounted || doc.value?.url !== target.url) return;
        const resume = consumeResumeRequest();
        const previous = state.getRecent(target.url);
        state.recordVisit(target.url);
        refreshContent();
        if (resume && previous && previous.scrollY > 0 && article) {
          const articleBottom = article.getBoundingClientRect().bottom + scrollY;
          window.scrollTo({ top: restoreReadingPosition(previous.scrollY, articleBottom, innerHeight), behavior: "instant" });
        }
        waitingForPage = false;
        measure();
        // 首访、显式续读或章节直达更新初始进度；普通重访仍保留以往续读位置。
        if (!previous || resume || route.hash) state.recordPosition(target.url, progress.value, window.scrollY);
      });
    });
  });
}

// 防止在页面切换时读到旧 DOM；清理旧文档保存计时器后，由新文档接管滚动。
watch(() => [route.path, route.query], queueVisit, { flush: "post" });
watch(preferences, applyReadingSettings, { deep: true, flush: "post" });
onContentUpdated(() => { void nextTick(refreshContent); });
onMounted(() => {
  mounted = true;
  if (typeof ResizeObserver !== "undefined") observer = new ResizeObserver(onResize);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize, { passive: true });
  window.addEventListener("pagehide", persistCurrentPosition);
  document.addEventListener("visibilitychange", persistCurrentPosition);
  queueVisit();
});
onBeforeUnmount(() => {
  mounted = false;
  cancelVisit();
  clearFeedback();
  resetReadingSettings();
  window.removeEventListener("scroll", onScroll);
  window.removeEventListener("resize", onResize);
  window.removeEventListener("pagehide", persistCurrentPosition);
  document.removeEventListener("visibilitychange", persistCurrentPosition);
});
</script>

<template>
  <div v-if="doc" ref="toolbar" class="ms-reading-tools" aria-label="文档阅读工具">
    <div class="ms-reading-meta">
      <span class="ms-reading-category">{{ doc.section }}</span>
      <span v-if="doc.updated" class="ms-reading-detail">
        <UiIcon name="clock" :size="14" /><time :datetime="doc.updated">更新于 {{ formatDocumentDate(doc.updated) }}</time>
      </span>
      <span v-if="doc.readingMinutes" class="ms-reading-detail">
        <UiIcon name="book" :size="14" />约 {{ doc.readingMinutes }} 分钟阅读
      </span>
    </div>
    <div class="ms-reading-actions">
      <button type="button" class="ms-reading-button ms-reading-bookmark" :aria-pressed="bookmarked" :disabled="!hydrated" @click="toggleBookmark">
        <UiIcon :name="bookmarked ? 'check' : 'bookmark'" :size="16" />
        {{ bookmarked ? "已收藏" : "收藏" }}
      </button>
      <button type="button" class="ms-reading-button" :aria-expanded="sharePanelOpen" @click="openShare">
        <UiIcon name="link" :size="16" />
        分享
      </button>
      <button type="button" ref="focusButton" class="ms-reading-button ms-reading-focus-toggle" :aria-pressed="focusMode" @click="toggleFocus">
        <UiIcon name="focus" :size="16" />
        {{ focusMode ? "退出专注" : "专注" }}
      </button>
      <button type="button" class="ms-reading-button" :aria-expanded="settingsPanelOpen" @click="openSettings">
        <UiIcon name="settings" :size="16" />
        排版
      </button>
    </div>
    <div v-if="sharePanelOpen" class="ms-reading-panel">
      <button type="button" class="ms-reading-button" @click="copyLink()">复制文档链接</button>
      <template v-if="headings.length">
        <div class="ms-reading-select-label">
          <label for="reading-share-heading">选择章节</label>
          <UiSelect id="reading-share-heading" v-model="selectedHeading" :options="headingOptions" label="选择要分享的章节" />
        </div>
        <button type="button" class="ms-reading-button" :disabled="!selectedHeading" @click="copyLink(true)">复制章节链接</button>
      </template>
    </div>
    <div v-if="settingsPanelOpen" class="ms-reading-panel ms-reading-preferences">
      <div class="ms-reading-setting">
        <span>正文字号</span>
        <div class="ms-reading-choices" role="group" aria-label="正文字号">
          <button v-for="choice in fontSizeChoices" :key="choice.value" type="button" :aria-pressed="preferences.fontSize === choice.value" @click="updatePreference('fontSize', choice.value)">{{ choice.label }}</button>
        </div>
      </div>
      <div class="ms-reading-setting">
        <span>正文行距</span>
        <div class="ms-reading-choices" role="group" aria-label="正文行距">
          <button v-for="choice in lineHeightChoices" :key="choice.value" type="button" :aria-pressed="preferences.lineHeight === choice.value" @click="updatePreference('lineHeight', choice.value)">{{ choice.label }}</button>
        </div>
      </div>
      <button type="button" class="ms-reading-button" @click="state.setPreferences({ fontSize: 'normal', lineHeight: 'normal' })">恢复默认</button>
    </div>
    <div class="ms-reading-progress" role="progressbar" aria-label="当前阅读进度" :aria-valuenow="progress" :aria-valuemin="0" :aria-valuemax="100">
      <span :style="{ transform: `scaleX(${progress / 100})` }"></span>
    </div>
    <div class="ms-reading-status" role="status" :class="{ 'has-feedback': feedback }">{{ feedback }}</div>
    <button v-if="floatingExit" class="ms-reading-floating-exit" type="button" @click="exitFocus">退出专注模式</button>
  </div>
</template>
