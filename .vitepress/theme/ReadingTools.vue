<script setup lang="ts">

/** 管理正文阅读进度、续读定位、收藏和排版设置，离开文章时释放监听。 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch
} from "vue";

import {
  onContentUpdated,
  useData,
  useRoute,
  withBase
} from "vitepress";

import {
  findDocument,
  formatDocumentDate
} from "./document-catalog";
import {
  useReadingState
} from "./reading-state";
import type {
  ReadingPreferences
} from "./reading-state";
import {
  calculateReadingProgress,
  consumeResumeUrl,
  readingDefaults,
  restoreReadingPosition
} from "./reading-model";
import UiIcon from "./UiIcon.vue";
import UiSelect from "./UiSelect.vue";
import "./reading-tools.css";

const {
  site
} = useData();

const route = useRoute();

const state = useReadingState();

const {
  preferences, hydrated
} = state;

const doc = computed(() => {
  return findDocument(route.path, site.value.base);
});

const bookmarked = computed(() => {
  return !!doc.value && state.isBookmarked(doc.value.url);
});

const progress = ref(0);

const focusMode = ref(false);

const toolbar = ref<HTMLElement>();

const focusButton = ref<HTMLButtonElement>();

const floatingExit = ref(false);

const sharePanelOpen = ref(false);

const settingsPanelOpen = ref(false);

const selectedHeading = ref("");

const headings = ref<{
  id: string;
  title: string;
}[]>([]);

const headingOptions = computed(() => {
  return headings.value.map(heading => {
    return {
      value: heading.id,
      label: heading.title
    };
  });
});

const feedback = ref("");

const fontSizeChoices: Array<{
  value: ReadingPreferences["fontSize"];
  label: string;
}> = [
  {
    value: "small",
    label: "小"
  },
  {
    value: "normal",
    label: "标准"
  },
  {
    value: "large",
    label: "大"
  }
];

const lineHeightChoices: Array<{
  value: ReadingPreferences["lineHeight"];
  label: string;
}> = [
  {
    value: "compact",
    label: "紧凑"
  },
  {
    value: "normal",
    label: "标准"
  },
  {
    value: "loose",
    label: "宽松"
  }
];

// 每次路由跳转都要清理上一页的任务，防止旧 DOM 的测量结果覆盖新文章。
const session: {
  mounted: boolean;
  activeUrl?: string;
  article: HTMLElement | null;
  observer?: ResizeObserver;
  visitFrame?: number;
  secondFrame?: number;
  measureFrame?: number;
  saveTimer?: ReturnType<typeof setTimeout>;
  feedbackTimer?: ReturnType<typeof setTimeout>;
  pendingPosition?: {
    url: string;
    progress: number;
    scrollY: number;
  };
  requestedScroll: boolean;
  waitingForPage: boolean;
} = {
  mounted: false,
  article: null,
  requestedScroll: false,
  waitingForPage: false
};

/**
 * 取消已注册的动画帧，尚未调度时直接跳过。
 * @param frame 浏览器返回的帧标识。
 * @returns {void} 无返回值
 */
function cancelFrame(frame: number | undefined): void {
  if (frame !== undefined) {
    cancelAnimationFrame(frame);
  }
}

/**
 * 同步提交尚未保存的最后一次阅读位置，并清除防抖任务。
 * @returns {void} 无返回值
 */
function flushPosition(): void {
  clearTimeout(session.saveTimer);

  if (!session.pendingPosition) {
    return;
  }

  const position = session.pendingPosition;

  session.pendingPosition = undefined;
  state.recordPosition(position.url, position.progress, position.scrollY);
}

/**
 * 页面隐藏或退出前补测最后一次滚动，避免丢失尚未渲染的进度。
 * @returns {void} 无返回值
 */
function persistCurrentPosition(): void {
  if (session.requestedScroll && session.activeUrl === doc.value?.url) {
    measure();
  }

  flushPosition();
}

/**
 * 计算顶部导航遮挡的有效高度，包含移动端页内导航。
 * @returns 顶部遮挡区域的底部坐标，单位为像素。
 */
function viewportHeaderHeight(): number {

  // VitePress 在手机和平板有独立页内导航，请勿把它算入有效阅读视窗。
  const nav = document.querySelector<HTMLElement>(".VPNavBar");

  const local = document.querySelector<HTMLElement>(".VPLocalNav");

  /**
   * 读取可见导航元素的底边并限制在视口内。
   * @param el 导航栏或页内导航元素。
   * @returns 底边的视口坐标，隐藏或缺失时返回零。
   */
  const visibleBottom = (el: HTMLElement | null): number => {
    if (!el || el.getClientRects().length === 0) {
      return 0;
    }

    const rect = el.getBoundingClientRect();

    return Math.max(0, Math.min(window.innerHeight, rect.bottom));
  };

  return Math.max(visibleBottom(nav), visibleBottom(local));
}

/**
 * 测量当前正文进度和浮动退出按钮，仅在滚动后延迟写入阅读位置。
 * @returns {void} 无返回值
 */
function measure(): void {
  if (!session.article || !session.activeUrl || session.waitingForPage) {
    return;
  }

  const rect = session.article.getBoundingClientRect();

  const header = viewportHeaderHeight();

  progress.value = calculateReadingProgress(rect.top, rect.height, header, innerHeight);
  floatingExit.value = focusMode.value && !!toolbar.value && toolbar.value.getBoundingClientRect().bottom < header;

  if (!session.requestedScroll) {
    return;
  }

  session.requestedScroll = false;
  session.pendingPosition = {
    url: session.activeUrl,
    progress: progress.value,
    scrollY: window.scrollY
  };
  clearTimeout(session.saveTimer);
  session.saveTimer = setTimeout(flushPosition, 350);
}

/**
 * 把同一帧的尺寸变化和滚动合并为一次测量。
 * @param scrolled 本次是否由滚动触发，默认否。
 * @returns {void} 无返回值
 */
function queueMeasure(scrolled = false): void {
  if (session.waitingForPage) {
    return;
  }

  session.requestedScroll ||= scrolled;

  if (session.measureFrame !== undefined) {
    return;
  }

  session.measureFrame = requestAnimationFrame(() => {
    session.measureFrame = undefined;
    measure();
  });
}

/**
 * 记录滚动意图，供下一次测量决定是否更新持久化位置。
 * @returns {void} 无返回值
 */
function onScroll(): void {
  queueMeasure(true);
}

/**
 * 视口或正文高度变化时重算进度，避免覆盖用户保存的位置。
 * @returns {void} 无返回值
 */
function onResize(): void {
  queueMeasure();
}

/**
 * 收集可分享的章节标题，并在原选中项消失时回退到首个章节。
 * @returns {void} 无返回值
 */
function collectHeadings(): void {
  if (!session.article) {
    return;
  }

  headings.value = [
    ...session.article.querySelectorAll<HTMLElement>("h2[id], h3[id], h4[id], h5[id], h6[id]")
  ].
      map(heading => {

        // VitePress 在标题里嵌了 # 锚点，去除这个装饰字符。
        const title = heading.textContent?.trim().replace(/\s*#\s*$/, "").replace(/^#\s*/, "") || heading.id;

        return {
          id: heading.id,
          title
        };
      });

  if (headings.value.every(heading => {
    return heading.id !== selectedHeading.value;
  })) {
    selectedHeading.value = headings.value[0]?.id || "";
  }
}

/**
 * 在当前正文内查找标题，转义特殊字符并忽略空标识。
 * @param id 文档标题的锚点标识。
 * @returns 对应的标题元素，正文或标题不存在时返回空值。
 */
function findHeading(id: string): HTMLElement | null {
  if (!id || !session.article) {
    return null;
  }

  return session.article.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
}

/**
 * 寻找越过导航下方参考线的最后一个标题。
 * @returns 当前章节标识，正文无标题时返回空字符串。
 */
function currentHeading(): string {
  const top = viewportHeaderHeight() + 40;

  let current = "";

  for (const {
    id
  } of headings.value) {
    const heading = findHeading(id);

    if (heading && heading.getBoundingClientRect().top <= top) {
      current = id;
    } else {
      break;
    }
  }

  return current || headings.value[0]?.id || "";
}

/**
 * 主题重建正文后重新绑定尺寸观察器，刷新标题和阅读进度。
 * @returns {void} 无返回值
 */
function refreshContent(): void {
  if (!session.mounted || !doc.value || session.activeUrl !== doc.value.url) {
    return;
  }

  const nextArticle = document.querySelector<HTMLElement>(".VPDoc .vp-doc");

  if (nextArticle !== session.article) {
    session.observer?.disconnect();
    session.article = nextArticle;

    if (session.article) {
      session.observer?.observe(session.article);
    }
  }

  collectHeadings();
  queueMeasure();
}

/**
 * 取消反馈计时并移除上一条操作结果。
 * @returns {void} 无返回值
 */
function clearFeedback(): void {
  clearTimeout(session.feedbackTimer);
  feedback.value = "";
}

/**
 * 显示最近一次操作结果并自动收起。
 * @param message 展示给读者的操作反馈。
 * @returns {void} 无返回值
 */
function showFeedback(message: string): void {
  clearTimeout(session.feedbackTimer);
  feedback.value = message;
  session.feedbackTimer = setTimeout(() => {
    feedback.value = "";
  }, 2400);
}

/**
 * 将字号、行距和专注状态应用于文章页，其他页面恢复主题样式。
 * @returns {void} 无返回值
 */
function applyReadingSettings(): void {
  if (!session.mounted) {
    return;
  }

  const root = document.documentElement;

  if (doc.value) {
    root.dataset.msReadingFont = preferences.value.fontSize;
    root.dataset.msReadingLeading = preferences.value.lineHeight;
    root.toggleAttribute("data-ms-reading-focus", focusMode.value);
  } else {
    delete root.dataset.msReadingFont;
    delete root.dataset.msReadingLeading;
    delete root.dataset.msReadingFocus;
  }

  queueMeasure();
}

/**
 * 离开阅读页面时移除写入根节点的排版与专注属性。
 * @returns {void} 无返回值
 */
function resetReadingSettings(): void {
  const root = document.documentElement;

  delete root.dataset.msReadingFont;
  delete root.dataset.msReadingLeading;
  delete root.dataset.msReadingFocus;
}

/**
 * 合并并保存单项排版变更，保留其他偏好。
 * @param key 要修改的字号或行距字段。
 * @param value 与当前字段匹配的设置值。
 * @returns {void} 无返回值
 */
function updatePreference<K extends keyof ReadingPreferences>(key: K, value: ReadingPreferences[K]): void {
  state.setPreferences({
    ...preferences.value,
    [key]: value
  });
}

/**
 * 切换专注阅读，退出时同步隐藏浮动按钮。
 * @returns {void} 无返回值
 */
function toggleFocus(): void {
  focusMode.value = !focusMode.value;
  applyReadingSettings();

  if (!focusMode.value) {
    floatingExit.value = false;
  }
}

/**
 * 退出专注模式并将键盘焦点交还给当前章节或工具栏。
 * @returns {void} 无返回值
 */
function exitFocus(): void {

  // 焦点不能留在已经移除的浮动退出按钮；返回正文附近的标题或工具栏。
  focusMode.value = false;
  floatingExit.value = false;
  applyReadingSettings();
  void nextTick(() => {
    const id = currentHeading();

    const heading = findHeading(id);

    if (heading) {
      heading.setAttribute("tabindex", "-1");
      heading.focus({
        preventScroll: true
      });
    } else {
      focusButton.value?.focus({
        preventScroll: true
      });
    }
  });
}

/**
 * 切换当前文档的收藏状态并显示结果。
 * @returns {void} 无返回值
 */
function toggleBookmark(): void {
  if (!doc.value) {
    return;
  }

  showFeedback(state.toggleBookmark(doc.value.url) ? "已添加到收藏" : "已取消收藏");
}

/**
 * 切换分享面板并预选读者所在章节。
 * @returns {void} 无返回值
 */
function openShare(): void {
  sharePanelOpen.value = !sharePanelOpen.value;
  settingsPanelOpen.value = false;

  if (sharePanelOpen.value) {
    selectedHeading.value = currentHeading();
  }
}

/**
 * 切换排版面板，同时收起分享面板。
 * @returns {void} 无返回值
 */
function openSettings(): void {
  settingsPanelOpen.value = !settingsPanelOpen.value;
  sharePanelOpen.value = false;
}

/**
 * 复制当前文档或所选章节地址，跳转其他页面后忽略旧反馈。
 * @param section 是否附加所选章节的锚点，默认复制文档链接。
 * @returns 复制成功或失败反馈处理完毕时结束。
 */
async function copyLink(section = false): Promise<void> {
  const target = doc.value;

  if (!target) {
    return;
  }

  const url = new URL(withBase(target.url), location.origin);

  if (section && selectedHeading.value) {
    url.hash = selectedHeading.value;
  }

  try {
    await navigator.clipboard.writeText(url.href);

    if (doc.value?.url === target.url) {
      showFeedback(section ? "章节链接已复制" : "文档链接已复制");
    }
  } catch {
    if (doc.value?.url === target.url) {
      showFeedback("复制失败，请检查浏览器剪贴板权限");
    }
  }
}

/**
 * 移除单次续读标记，保留历史状态及显式章节锚点。
 * @returns 仅在存在续读标记且未指定章节时返回真。
 */
function consumeResumeRequest(): boolean {
  const request = consumeResumeUrl(location.href);

  if (!request.marked) {
    return false;
  }

  // 去掉一次性标记，刷新或普通返回时不会再次触发显式续读。
  history.replaceState(history.state, "", request.href);

  return request.shouldResume;
}

/**
 * 切换文章前取消延迟任务并保存旧位置，阻止页面过渡期间误写进度。
 * @returns {void} 无返回值
 */
function cancelVisit(): void {
  cancelFrame(session.visitFrame);
  cancelFrame(session.secondFrame);
  cancelFrame(session.measureFrame);
  session.visitFrame = undefined;
  session.secondFrame = undefined;
  session.measureFrame = undefined;
  session.requestedScroll = false;
  flushPosition();
  session.observer?.disconnect();
  session.article = null;
  session.waitingForPage = true;
}

/**
 * 等待路由和主题完成滚动后再记录新文章，按单次请求恢复阅读位置。
 * @returns {void} 无返回值
 */
function queueVisit(): void {
  if (!session.mounted) {
    return;
  }

  const target = doc.value;

  const routeChanged = session.activeUrl !== target?.url;

  if (routeChanged) {
    headings.value = [];
    selectedHeading.value = "";
    focusMode.value = false;
    floatingExit.value = false;
    settingsPanelOpen.value = false;
    sharePanelOpen.value = false;
    clearFeedback();
    progress.value = 0;
  }

  cancelVisit();
  session.activeUrl = target?.url;
  applyReadingSettings();

  if (!target) {
    session.waitingForPage = false;

    return;
  }

  void nextTick(() => {
    if (!session.mounted || doc.value?.url !== target.url) {
      return;
    }

    cancelFrame(session.visitFrame);
    cancelFrame(session.secondFrame);
    session.visitFrame = requestAnimationFrame(() => {
      session.visitFrame = undefined;
      session.secondFrame = requestAnimationFrame(() => {
        session.secondFrame = undefined;

        if (!session.mounted || doc.value?.url !== target.url) {
          return;
        }

        const resume = consumeResumeRequest();

        const previous = state.getRecent(target.url);

        state.recordVisit(target.url);
        refreshContent();

        if (resume && previous && previous.scrollY > 0 && session.article) {
          const articleBottom = session.article.getBoundingClientRect().bottom + scrollY;

          window.scrollTo({
            top: restoreReadingPosition(previous.scrollY, articleBottom, innerHeight),
            behavior: "instant"
          });
        }

        session.waitingForPage = false;
        measure();

        // 首访、显式续读或章节直达更新初始进度；普通重访仍保留以往续读位置。
        if (!previous || resume || route.hash) {
          state.recordPosition(target.url, progress.value, window.scrollY);
        }
      });
    });
  });
}

// 防止在页面切换时读到旧 DOM；清理旧文档保存计时器后，由新文档接管滚动。
watch(() => {
  return [
    route.path,
    route.query
  ];
}, queueVisit, {
  flush: "post"
});
watch(preferences, applyReadingSettings, {
  deep: true,
  flush: "post"
});
onContentUpdated(() => {
  void nextTick(refreshContent);
});
onMounted(() => {
  session.mounted = true;

  if (typeof ResizeObserver !== "undefined") {
    session.observer = new ResizeObserver(onResize);
  }

  window.addEventListener("scroll", onScroll, {
    passive: true
  });
  window.addEventListener("resize", onResize, {
    passive: true
  });
  window.addEventListener("pagehide", persistCurrentPosition);
  document.addEventListener("visibilitychange", persistCurrentPosition);
  queueVisit();
});
onBeforeUnmount(() => {
  session.mounted = false;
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
  <div
    v-if="doc"
    ref="toolbar"
    class="ms-reading-tools"
    aria-label="文档阅读工具"
  >
    <div class="ms-reading-meta">
      <span class="ms-reading-category">
        {{ doc.section }}
      </span>
      <span
        v-if="doc.updated"
        class="ms-reading-detail"
      >
        <UiIcon
          name="clock"
          :size="14"
        /><time :datetime="doc.updated">
          更新于 {{ formatDocumentDate(doc.updated) }}
        </time>
      </span>
      <span
        v-if="doc.readingMinutes"
        class="ms-reading-detail"
      >
        <UiIcon
          name="book"
          :size="14"
        />约 {{ doc.readingMinutes }} 分钟阅读
      </span>
    </div>
    <div class="ms-reading-actions">
      <button
        type="button"
        class="ms-reading-button ms-reading-bookmark"
        :aria-pressed="bookmarked"
        :disabled="!hydrated"
        @click="toggleBookmark"
      >
        <UiIcon
          :name="bookmarked ? 'check' : 'bookmark'"
          :size="16"
        />
        {{ bookmarked ? "已收藏" : "收藏" }}
      </button>
      <button
        type="button"
        class="ms-reading-button"
        :aria-expanded="sharePanelOpen"
        @click="openShare"
      >
        <UiIcon
          name="link"
          :size="16"
        />
        分享
      </button>
      <button
        ref="focusButton"
        type="button"
        class="ms-reading-button ms-reading-focus-toggle"
        :aria-pressed="focusMode"
        @click="toggleFocus"
      >
        <UiIcon
          name="focus"
          :size="16"
        />
        {{ focusMode ? "退出专注" : "专注" }}
      </button>
      <button
        type="button"
        class="ms-reading-button"
        :aria-expanded="settingsPanelOpen"
        @click="openSettings"
      >
        <UiIcon
          name="settings"
          :size="16"
        />
        排版
      </button>
    </div>
    <div
      v-if="sharePanelOpen"
      class="ms-reading-panel"
    >
      <button
        type="button"
        class="ms-reading-button"
        @click="copyLink()"
      >
        复制文档链接
      </button>
      <template v-if="headings.length > 0">
        <div class="ms-reading-select-label">
          <label for="reading-share-heading">
            选择章节
          </label>
          <UiSelect
            id="reading-share-heading"
            v-model="selectedHeading"
            :options="headingOptions"
            label="选择要分享的章节"
          />
        </div>
        <button
          type="button"
          class="ms-reading-button"
          :disabled="!selectedHeading"
          @click="copyLink(true)"
        >
          复制章节链接
        </button>
      </template>
    </div>
    <div
      v-if="settingsPanelOpen"
      class="ms-reading-panel ms-reading-preferences"
    >
      <div class="ms-reading-setting">
        <span>正文字号</span>
        <div
          class="ms-reading-choices"
          role="group"
          aria-label="正文字号"
        >
          <button
            v-for="choice in fontSizeChoices"
            :key="choice.value"
            type="button"
            :aria-pressed="preferences.fontSize === choice.value"
            @click="updatePreference('fontSize', choice.value)"
          >
            {{ choice.label }}
          </button>
        </div>
      </div>
      <div class="ms-reading-setting">
        <span>正文行距</span>
        <div
          class="ms-reading-choices"
          role="group"
          aria-label="正文行距"
        >
          <button
            v-for="choice in lineHeightChoices"
            :key="choice.value"
            type="button"
            :aria-pressed="preferences.lineHeight === choice.value"
            @click="updatePreference('lineHeight', choice.value)"
          >
            {{ choice.label }}
          </button>
        </div>
      </div>
      <button
        type="button"
        class="ms-reading-button"
        @click="state.setPreferences(readingDefaults)"
      >
        恢复默认
      </button>
    </div>
    <div
      class="ms-reading-progress"
      role="progressbar"
      aria-label="当前阅读进度"
      :aria-valuenow="progress"
      :aria-valuemin="0"
      :aria-valuemax="100"
    >
      <span :style="{ transform: `scaleX(${progress / 100})` }"></span>
    </div>
    <div
      class="ms-reading-status"
      role="status"
      :class="{ 'has-feedback': feedback }"
    >
      {{ feedback }}
    </div>
    <button
      v-if="floatingExit"
      class="ms-reading-floating-exit"
      type="button"
      @click="exitFocus"
    >
      退出专注模式
    </button>
  </div>
</template>
