<script setup lang="ts">

/**
 * 文档中心：按检索条件和分类筛选目录，提供进入真实文章的统一入口。
 * 展示数据以文档目录为准，筛选仅作用于当前视图，不修改实际文档或导航配置。
 */
import {
  computed,
  onMounted,
  ref,
  watch
} from "vue";

import {
  useRoute,
  useRouter,
  withBase
} from "vitepress";

import UiIcon from "./UiIcon.vue";
import {
  clampProgress
} from "./reading-model";
import UiSelect from "./UiSelect.vue";
import {
  visibleDocuments as centerDocuments,
  visibleDocumentUrls,
  findDocument,
  formatDocumentDate
} from "./document-catalog";
import type {
  CatalogDocument
} from "./document-catalog";
import {
  documentSections
} from "../document-visibility";
import {
  useReadingState
} from "./reading-state";
import {
  compareDocumentTitles
} from "../document-sort";

type TView = "all" | "bookmarks" | "recent";
type TSort = "activity" | "updated" | "title";
const views: {
  value: TView;
  label: string;
}[] = [
  {
    value: "all",
    label: "全部文档"
  },
  {
    value: "bookmarks",
    label: "我的收藏"
  },
  {
    value: "recent",
    label: "最近阅读"
  }
];

const sectionOptions = [
  {
    value: "all",
    label: "全部分类"
  },
  ...documentSections
];

const view = ref<TView>("all");

const section = ref("all");

const query = ref("");

const sort = ref<TSort>("updated");

// 全部文档、收藏、阅读记录使用相同下拉组件，按当前视图提供合法排序方式。
const sortOptions = computed<{
  value: TSort;
  label: string;
}[]>(() => {
  return [
    ...(view.value === "all" ? [] : [
      {
        value: "activity" as const,
        label: view.value === "recent" ? "最近阅读优先" : "最近收藏优先"
      }
    ]),
    {
      value: "updated",
      label: "最近更新优先"
    },
    {
      value: "title",
      label: "标题排序"
    }
  ];
});

const confirmClear = ref(false);

const route = useRoute();

const router = useRouter();

const {
  recent, bookmarks, removeBookmark, clearHistory, resumeUrl
} = useReadingState();

interface IEntry {
  doc: CatalogDocument;
  progress?: number;
  activityAt?: string | number;
}

// 兼容首页快捷链接中的分类标识和中文名称。
/**
 * 从路由恢复视图和分类，切换视图时重置排序和清空确认状态。
 * @returns {void} 无返回值
 */
function applyRouteQuery(): void {
  const params = new URLSearchParams(route.query || "");

  const nextView = views.find(item => {
    return item.value === params.get("view");
  })?.value || "all";

  const requestedSection = params.get("section");

  const nextSection = sectionOptions.find(item => {
    return item.value === requestedSection || item.label === requestedSection;
  })?.value || "all";

  if (view.value !== nextView) {
    sort.value = nextView === "all" ? "updated" : "activity";
    confirmClear.value = false;
  }

  view.value = nextView;
  section.value = nextSection;
}

onMounted(applyRouteQuery);
watch(() => {
  return route.query;
}, applyRouteQuery);

/**
 * 把非默认筛选条件写入当前路由，以便复制或重新打开链接。
 * @returns {void} 无返回值
 */
function applyFiltersToUrl(): void {
  const params = new URLSearchParams();

  if (view.value !== "all") {
    params.set("view", view.value);
  }

  if (section.value !== "all") {
    params.set("section", section.value);
  }

  const suffix = params.size > 0 ? `?${params}` : "";

  // 只更新 URL 查询参数，确保路由状态与浏览器地址一致。
  if (route.query !== suffix) {
    void router.go(withBase(`/document-center/${suffix}`), {
      replace: true
    });
  }
}

/**
 * 切换列表时清除旧视图的搜索、筛选和确认状态。
 * @param next 全部文档、收藏或最近阅读视图。
 * @returns {void} 无返回值
 */
function changeView(next: TView): void {
  if (view.value === next) {
    return;
  }

  view.value = next;
  section.value = "all";
  query.value = "";
  sort.value = next === "all" ? "updated" : "activity";
  confirmClear.value = false;
  applyFiltersToUrl();
}

/**
 * 选定分类并同步地址栏。
 * @param next 分类标识，all 表示不过滤分类。
 * @returns {void} 无返回值
 */
function changeSection(next: string): void {
  section.value = next;
  applyFiltersToUrl();
}

// 文档中心仅展示这三个分区，收藏和阅读记录也使用同一范围。
const recentEntries = computed<IEntry[]>(() => {
  return recent.value.flatMap(record => {
    const doc = findDocument(record.url);

    return doc && visibleDocumentUrls.has(doc.url)
      ? [
        {
          doc,
          activityAt: record.visitedAt,
          progress: record.progress
        }
      ] : [];
  });
});

const bookmarkEntries = computed<IEntry[]>(() => {
  return bookmarks.value.flatMap(record => {
    const doc = findDocument(record.url);

    return doc && visibleDocumentUrls.has(doc.url)
      ? [
        {
          doc,
          activityAt: record.savedAt
        }
      ] : [];
  });
});

const entries = computed<IEntry[]>(() => {
  if (view.value === "recent") {
    return recentEntries.value;
  }

  if (view.value === "bookmarks") {
    return bookmarkEntries.value;
  }

  return centerDocuments.map(doc => {
    return {
      doc
    };
  });
});

const counts = computed(() => {
  return Object.fromEntries(sectionOptions.map(option => {
    const matches = option.value === "all" ? entries.value : entries.value.filter(item => {
      return item.doc.relative.startsWith(`${option.value}/`);
    });

    return [
      option.value,
      matches.length
    ];
  }));
});

const viewCounts = computed(() => {
  return {
    all: centerDocuments.length,
    bookmarks: bookmarkEntries.value.length,
    recent: recentEntries.value.length
  };
});

/**
 * 统一标题与查询词的全半角和大小写。
 * @param value 标题、文件名或查询词。
 * @returns 适合逐词匹配的文本。
 */
const normalizeText = (value: string): string => {
  return value.normalize("NFKC").toLocaleLowerCase("zh-CN");
};

/**
 * 将活动和更新时间转换为统一的排序值。
 * @param value 日期字符串、毫秒时间戳或空值。
 * @returns 毫秒时间戳，缺失或无效日期返回零。
 */
const dateValue = (value: string | number | null | undefined): number => {
  if (value === null || value === undefined) {
    return 0;
  }

  const timestamp = typeof value === "number" ? value : Date.parse(value);

  return Number.isFinite(timestamp) ? timestamp : 0;
};

/**
 * 同一时间的文档按相对路径稳定排序，保证服务端和客户端结果一致。
 * @param a 左侧文档条目。
 * @param b 右侧文档条目。
 * @returns 负数表示前者在先，零表示路径一致。
 */
const stablePathOrder = (a: IEntry, b: IEntry): number => {
  return (a.doc.relative < b.doc.relative ? -1 : (a.doc.relative > b.doc.relative ? 1 : 0));
};

const filteredEntries = computed(() => {
  const terms = normalizeText(query.value).trim().split(/\s+/).filter(Boolean);

  const matches = entries.value.filter(({
    doc
  }) => {
    if (section.value !== "all" && !doc.relative.startsWith(`${section.value}/`)) {
      return false;
    }

    const title = normalizeText(`${doc.title} ${doc.relative.split("/").pop()?.replace(/\.md$/i, "") ?? ""}`);

    return terms.every(term => {
      return title.includes(term);
    });
  });

  matches.sort((a, b) => {
    if (sort.value === "title") {
      return compareDocumentTitles(a.doc, b.doc);
    }

    if (sort.value === "activity") {
      return dateValue(b.activityAt) - dateValue(a.activityAt) || stablePathOrder(a, b);
    }

    return dateValue(b.doc.updated) - dateValue(a.doc.updated) || stablePathOrder(a, b);
  });

  return matches;
});

/**
 * 清空搜索词及分类筛选，保留当前视图与排序。
 * @returns {void} 无返回值
 */
function resetFilters(): void {
  query.value = "";
  section.value = "all";
  applyFiltersToUrl();
}

/**
 * 仅取消选中文档的收藏，保留最近阅读记录。
 * @param url 文档的站内地址。
 * @returns {void} 无返回值
 */
function removeSaved(url: string): void {
  removeBookmark(url);
}

/**
 * 用户确认后清空最近阅读列表并收起确认区域。
 * @returns {void} 无返回值
 */
function confirmClearHistory(): void {
  clearHistory();
  confirmClear.value = false;
}

</script>

<template>
  <main
    class="document-center"
    aria-labelledby="document-center-title"
  >
    <header class="center-hero">
      <p class="center-overline">
        <UiIcon
          name="book"
          :size="16"
        /> 知识库 · 文档中心
      </p>
      <div class="center-hero-content">
        <div>
          <h1 id="document-center-title">
            全部文档
          </h1>
          <p>按分类浏览技术知识，快速找到需要的文档，也可以继续上次的阅读。</p>
        </div>
        <div class="center-total">
          <strong>{{ centerDocuments.length }}</strong><span>篇文档</span>
        </div>
      </div>
    </header>

    <div class="center-filter-bar">
      <div
        class="center-tabs"
        role="group"
        aria-label="文档视图"
      >
        <button
          v-for="option in views"
          :key="option.value"
          type="button"
          :aria-pressed="view === option.value"
          :class="{ selected: view === option.value }"
          @click="changeView(option.value)"
        >
          {{ option.label }} <span>{{ viewCounts[option.value] }}</span>
        </button>
      </div>

      <section
        class="center-filters"
        aria-label="文档筛选"
      >
        <div class="center-controls">
          <label class="center-input">
            <span>标题筛选</span>
            <span class="search-field">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                stroke="currentColor"
                stroke-width="1.7"
                fill="none"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <circle
                  cx="10.8"
                  cy="10.8"
                  r="6.8"
                /><path d="m16 16 4.5 4.5" />
              </svg>
              <input
                v-model="query"
                type="search"
                autocomplete="off"
                placeholder="输入文档标题或文件名"
              />
            </span>
          </label>
          <div class="center-input center-sort">
            <label for="center-sort-select">
              排序方式
            </label>
            <UiSelect
              id="center-sort-select"
              v-model="sort"
              :options="sortOptions"
              label="排序方式"
            />
          </div>
        </div>
        <div
          class="center-sections"
          role="group"
          aria-label="文档分类"
        >
          <button
            v-for="option in sectionOptions"
            :key="option.value"
            type="button"
            :aria-pressed="section === option.value"
            :class="{ selected: section === option.value }"
            @click="changeSection(option.value)"
          >
            {{ option.label }} <span>{{ counts[option.value] }}</span>
          </button>
        </div>
        <p
          v-if="view !== 'all'"
          class="center-note"
        >
          {{ view === 'recent' ? '阅读记录和进度' : '收藏' }}仅保存在当前浏览器，不会上传或跨设备同步。
        </p>
      </section>
    </div>

    <section
      class="center-results"
      aria-label="文档列表"
    >
      <div class="results-heading">
        <p
          role="status"
          aria-live="polite"
        >
          {{ view === 'all' ? '找到' : '显示' }} <strong>{{ filteredEntries.length }}</strong> 篇文档
        </p>
        <div
          v-if="view === 'recent' && entries.length > 0"
          class="clear-controls"
        >
          <template v-if="confirmClear">
            <span>确定清空本机记录？</span>
            <button
              type="button"
              class="text-control"
              @click="confirmClearHistory"
            >
              确认清空
            </button>
            <button
              type="button"
              class="text-control"
              @click="confirmClear = false"
            >
              取消
            </button>
          </template>
          <button
            v-else
            type="button"
            class="text-control"
            @click="confirmClear = true"
          >
            清空记录
          </button>
        </div>
      </div>
      <div
        v-if="filteredEntries.length > 0"
        class="center-grid"
      >
        <article
          v-for="entry in filteredEntries"
          :key="entry.doc.url"
          class="document-card"
        >
          <a
            class="card-main"
            :href="withBase(entry.doc.url)"
          >
            <span class="card-topic">
              <UiIcon
                name="file"
                :size="16"
              />
              <span>{{ entry.doc.section }}</span>
              <UiIcon
                class="card-arrow"
                name="arrow"
                :size="16"
              />
            </span>
            <span class="card-title">
              {{ entry.doc.title }}
            </span>
            <span class="card-metadata">
              <span v-if="entry.doc.updated">
                <time :datetime="entry.doc.updated">
                  {{ formatDocumentDate(entry.doc.updated) }}
                </time> 更新
              </span>
              <span v-else>
                暂无更新记录
              </span>
              <span v-if="entry.doc.readingMinutes">
                约 {{ entry.doc.readingMinutes }} 分钟
              </span>
            </span>
          </a>
          <div
            v-if="view === 'recent'"
            class="card-footer reading-footer"
          >
            <div class="card-progress-wrap">
              <progress
                :value="clampProgress(entry.progress)"
                max="100"
                :aria-label="`${entry.doc.title} 阅读进度`"
              >
                {{ clampProgress(entry.progress) }}%
              </progress>
              <span>{{ clampProgress(entry.progress) }}%</span>
            </div>
            <a
              class="resume-link"
              :href="withBase(resumeUrl(entry.doc.url))"
            >
              继续阅读 <UiIcon
                name="arrow"
                :size="15"
              />
            </a>
          </div>
          <div
            v-else-if="view === 'bookmarks'"
            class="card-footer bookmark-footer"
          >
            <span>收藏于 {{ formatDocumentDate(entry.activityAt) }}</span>
            <button
              type="button"
              class="text-control"
              :aria-label="`取消收藏 ${entry.doc.title}`"
              @click="removeSaved(entry.doc.url)"
            >
              取消收藏
            </button>
          </div>
        </article>
      </div>
      <div
        v-else
        class="center-empty"
      >
        <UiIcon
          :name="view === 'recent' ? 'clock' : 'book'"
          :size="36"
        />
        <h2>{{ entries.length === 0 ? (view === 'recent' ? '还没有阅读记录' : view === 'bookmarks' ? '还没有收藏的文档' : '暂无文档') : '没有符合条件的文档' }}</h2>
        <p>{{ entries.length === 0 ? '打开一篇感兴趣的文档，开始你的知识积累。' : '试试其他标题关键词，或切换文档分类。' }}</p>
        <button
          v-if="entries.length === 0 && view !== 'all'"
          type="button"
          class="empty-action"
          @click="changeView('all')"
        >
          浏览全部文档
        </button>
        <button
          v-else-if="query || section !== 'all'"
          type="button"
          class="empty-action"
          @click="resetFilters"
        >
          清除筛选
        </button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.document-center {
  margin: 0 auto;
  padding: 48px 32px 80px;
  min-width: 0;
  max-width: 1184px;
  color: var(--vp-c-text-1);
}

.center-hero {
  padding: 28px 32px;
  border: 1px solid var(--ms-border, var(--vp-c-divider));
  border-radius: 16px;
  background: linear-gradient(120deg, var(--vp-c-brand-soft), transparent 80%), var(--vp-c-bg);
}

.center-overline {
  display: flex;
  align-items: center;
  font-size: 13px;
  font-weight: 600;
  color: var(--vp-c-brand-1);
  gap: 8px;
}

.center-hero-content {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  margin-top: 16px;
}

.center-hero h1 {
  margin-bottom: 8px;
  line-height: 1.35;
  font-size: clamp(29px, 4vw, 38px);
  font-weight: 700;
  letter-spacing: -0.035em;
}

.center-hero-content p {
  line-height: 1.75;
  font-size: 15px;
  color: var(--vp-c-text-2);
}

.center-total {
  display: flex;
  align-items: baseline;
  font-size: 13px;
  white-space: nowrap;
  color: var(--vp-c-text-2);
  gap: 7px;
}

.center-total strong {
  line-height: 1.2;
  font-size: 34px;
  font-weight: 700;
  color: var(--vp-c-brand-1);
  font-variant-numeric: tabular-nums;
}

/* 吸顶层保持在导航下面，使用不透明背景覆盖滚动经过的卡片。 */
.center-filter-bar {
  --center-sticky-top: var(--vp-layout-top-height, 0px);

  position: sticky;
  top: var(--center-sticky-top);
  z-index: calc(var(--vp-z-index-nav, 30) - 1);
  margin: 28px 0 24px;
  padding: 12px 0 16px;
  border-bottom: 1px solid var(--ms-border, var(--vp-c-divider));
  background: var(--vp-c-bg);
  max-height: calc(100svh - var(--center-sticky-top) - 80px);
  overflow-y: auto;
}

@media (min-width: 60rem) {
  .center-filter-bar {
    --center-sticky-top: calc(var(--vp-nav-height) + var(--vp-layout-top-height, 0px));
  }
}

.center-tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin: 0 0 20px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--ms-border, var(--vp-c-divider));
  gap: 8px;
}

.center-tabs button,
.center-sections button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid transparent;
  border-radius: var(--ms-form-radius, 8px);
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;
  color: var(--vp-c-text-2);
  gap: 8px;
}

.center-tabs button span,
.center-sections button span {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.center-tabs button:hover,
.center-sections button:hover {
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-1);
}

.center-tabs button.selected,
.center-sections button.selected {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.center-filters {
  display: grid;
  gap: 16px;
}

.center-controls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(180px, 240px);
  gap: 16px;
}

.center-input {
  display: grid;
  min-width: 0;
  line-height: var(--ms-form-line-height, 20px);
  font-size: 13px;
  color: var(--vp-c-text-2);
  gap: 8px;
}

/* 搜索框与共享下拉组件保持同一高度和视觉边距。 */
.search-field {
  border: 1px solid var(--ms-border, var(--vp-c-divider));
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
  background-color: var(--ms-surface, var(--vp-c-bg));
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  font-family: inherit;
  font-size: 14px;
  color: var(--vp-c-text-1);
}

.search-field {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-inline: var(--ms-form-padding, 12px);
}

.search-field:focus-within {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.search-field svg {
  flex-shrink: 0;
  color: var(--vp-c-text-2);
}

.search-field input {
  flex: 1;
  padding: 10px 0;
  outline: none;
  width: 100%;
  min-width: 0;
  line-height: inherit;
}

.search-field input::placeholder {
  color: var(--vp-c-text-2);
}

.center-sections {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.center-sections button {
  border-color: var(--ms-border, var(--vp-c-divider));
  min-height: var(--ms-form-compact-height, 32px);
  font-size: 13px;
  padding-block: 4px;
}

.center-note {
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.center-results {
  scroll-margin-top: calc(var(--vp-nav-height) + 18px);
  outline: none;
}

.results-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  margin: 0 0 12px;
  min-height: 36px;
  font-size: 14px;
  color: var(--vp-c-text-2);
  gap: 8px;
}

.results-heading strong {
  font-weight: 600;
  color: var(--vp-c-text-1);
  font-variant-numeric: tabular-nums;
}

.clear-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.text-control,
.resume-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--ms-form-compact-height, 32px);
  line-height: var(--ms-form-line-height, 20px);
}

.text-control {
  padding: 4px 8px;
  border-radius: var(--ms-form-radius, 8px);
  cursor: pointer;
  font-size: 13px;
  white-space: nowrap;
  color: var(--vp-c-brand-1);
}

.text-control:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.center-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.document-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--ms-border, var(--vp-c-divider));
  border-radius: 12px;
  background: var(--ms-surface, var(--vp-c-bg));
  min-width: 0;
}

.document-card:hover {
  border-color: var(--vp-c-brand-1);
}

.card-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  padding: 16px;
  border-radius: inherit;
  min-width: 0;
  text-decoration: none;
  gap: 8px;
}

.card-topic {
  display: flex;
  align-items: center;
  min-width: 0;
  line-height: var(--ms-form-line-height, 20px);
  font-size: 12px;
  font-weight: 500;
  color: var(--vp-c-brand-1);
  gap: 8px;
}

.card-topic > span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.card-topic svg {
  flex: none;
}

.card-title {
  line-height: 1.6;
  font-size: 16px;
  font-weight: 600;
  color: var(--vp-c-text-1);
  overflow-wrap: anywhere;
}

.card-main:hover .card-title {
  color: var(--vp-c-brand-1);
}

.card-metadata {
  display: flex;
  flex-wrap: wrap;
  margin-top: auto;
  line-height: 1.7;
  font-size: 12px;
  color: var(--vp-c-text-2);
  gap: 4px 10px;
  font-variant-numeric: tabular-nums;
}

.card-arrow {
  margin-inline-start: auto;
  color: var(--vp-c-text-2);
}

.card-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  margin: 0 16px;
  padding: 8px 0;
  border-top: 1px solid var(--ms-border, var(--vp-c-divider));
  font-size: 12px;
  color: var(--vp-c-text-2);
  gap: 8px;
}

.card-progress-wrap {
  display: flex;
  flex: 1;
  align-items: center;
  min-width: min(120px, 100%);
  gap: 8px;
  font-variant-numeric: tabular-nums;
}

.card-progress-wrap progress {
  flex: 1;
  border: 0;
  border-radius: 5px;
  background: var(--vp-c-bg-soft);
  width: 100%;
  min-width: 0;
  height: 5px;
  overflow: hidden;
  color: var(--vp-c-brand-1);
  appearance: none;
}

.card-progress-wrap progress::-webkit-progress-bar {
  background: var(--vp-c-bg-soft);
}

.card-progress-wrap progress::-webkit-progress-value {
  background: var(--vp-c-brand-1);
}

.card-progress-wrap progress::-moz-progress-bar {
  background: var(--vp-c-brand-1);
}

.resume-link {
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  color: var(--vp-c-brand-1);
  gap: 4px;
}

.resume-link svg {
  flex: none;
}

.center-empty {
  display: grid;
  padding: 48px 16px;
  border: 1px dashed var(--ms-border, var(--vp-c-divider));
  border-radius: 12px;
  text-align: center;
  color: var(--vp-c-text-2);
  place-items: center;
  gap: 12px;
}

.center-empty > svg {
  color: var(--vp-c-brand-1);
}

.center-empty h2 {
  font-size: 18px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.center-empty p {
  line-height: 1.65;
  font-size: 14px;
}

.empty-action {
  margin-top: 4px;
  padding: 8px 16px;
  border: 1px solid var(--vp-c-brand-1);
  border-radius: var(--ms-form-radius, 8px);
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;
  color: var(--vp-c-brand-1);
}

.empty-action:hover {
  background: var(--vp-c-brand-soft);
}

.document-center :is(a, button):focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

@media (max-width: 900px) {
  .center-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 600px) {
  .document-center {
    padding: 24px 16px 56px;
  }

  .center-hero {
    padding: 24px 20px;
  }

  .center-hero-content {
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }

  .center-total strong {
    font-size: 28px;
  }

  .center-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin: 0 0 16px;
  }

  .center-tabs button {
    flex-wrap: wrap;
    min-width: 0;
    min-height: var(--ms-form-height, 44px);
    font-size: 13px;
    padding-inline: 4px;
    gap: 4px;
  }

  .center-controls {
    grid-template-columns: 1fr;
    gap: 12px;
  }

  .center-grid {
    grid-template-columns: 1fr;
  }

  .center-sections button,
  .text-control,
  .resume-link {
    min-height: var(--ms-form-height, 44px);
  }
}

@media (max-width: 374px) {
  /* 小屏保留每个可切换视图的完整标题和计数，避免其中一个标签独自掉到下一行。 */
  .center-tabs button {
    flex-direction: column;
    justify-content: center;
    gap: 2px;
  }
}
</style>
