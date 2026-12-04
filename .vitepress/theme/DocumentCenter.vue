<script setup lang="ts">
/**
 * 文档中心：按检索条件和分类筛选目录，提供进入真实文章的统一入口。
 * 展示数据以文档目录为准，筛选仅作用于当前视图，不修改实际文档或导航配置。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter, withBase } from 'vitepress';
import UiIcon from './UiIcon.vue';
import UiSelect from './UiSelect.vue';
import { documents, findDocument, formatDocumentDate, type CatalogDocument } from './document-catalog';
import { useReadingState } from './reading-state';

type View = 'all' | 'bookmarks' | 'recent';
type Sort = 'activity' | 'updated' | 'title';
const views: { value: View; label: string }[] = [
  { value: 'all', label: '全部文档' },
  { value: 'bookmarks', label: '我的收藏' },
  { value: 'recent', label: '最近阅读' }
];
const sectionOptions = [
  { value: 'all', label: '全部分类' },
  { value: 'micro-tools', label: '工具与组件' },
  { value: 'learn', label: '学习笔记' },
  { value: 'interview-files', label: '面试资料' },
  { value: 'projects', label: '项目实践' }
];
const view = ref<View>('all');
const section = ref('all');
const query = ref('');
const sort = ref<Sort>('updated');
// 全部文档、收藏、阅读记录使用相同下拉组件，按当前视图提供合法排序方式。
const sortOptions = computed<{ value: Sort; label: string }[]>(() => [
  ...(view.value !== 'all' ? [{ value: 'activity' as const, label: view.value === 'recent' ? '最近阅读优先' : '最近收藏优先' }] : []),
  { value: 'updated', label: '最近更新优先' },
  { value: 'title', label: '标题排序' }
]);
const currentPage = ref(1);
const pageSize = 12;
const confirmClear = ref(false);
const results = ref<HTMLElement>();
const route = useRoute();
const router = useRouter();
const { recent, bookmarks, removeBookmark, clearHistory, resumeUrl } = useReadingState();

type Entry = {
  doc: CatalogDocument;
  progress?: number;
  activityAt?: string | number;
};

// Query links from homepage shortcuts support both slugs and Chinese section labels.
function applyRouteQuery() {
  const params = new URLSearchParams(route.query || '');
  const nextView = views.find(item => item.value === params.get('view'))?.value || 'all';
  const requestedSection = params.get('section');
  const nextSection = sectionOptions.find(item => item.value === requestedSection || item.label === requestedSection)?.value || 'all';
  if (view.value !== nextView) sort.value = nextView === 'all' ? 'updated' : 'activity';
  view.value = nextView;
  section.value = nextSection;
}
onMounted(applyRouteQuery);
watch(() => route.query, applyRouteQuery);

function applyFiltersToUrl() {
  const params = new URLSearchParams();
  if (view.value !== 'all') params.set('view', view.value);
  if (section.value !== 'all') params.set('section', section.value);
  const suffix = params.size ? `?${params}` : '';
  // Keep browser navigation/route.query in sync; no page reload for query-only changes.
  if (route.query !== suffix) void router.go(withBase(`/document-center/${suffix}`), { replace: true });
}
function changeView(next: View) {
  if (view.value === next) return;
  view.value = next;
  section.value = 'all';
  query.value = '';
  sort.value = next === 'all' ? 'updated' : 'activity';
  confirmClear.value = false;
  applyFiltersToUrl();
}
function changeSection(next: string) {
  section.value = next;
  applyFiltersToUrl();
}

const entries = computed<Entry[]>(() => {
  if (view.value === 'all') return documents.map(doc => ({ doc }));
  if (view.value === 'recent') {
    return recent.value.flatMap(record => {
      const doc = findDocument(record.url);
      return doc ? [{ doc, activityAt: record.visitedAt, progress: record.progress }] : [];
    });
  }
  return bookmarks.value.flatMap(record => {
    const doc = findDocument(record.url);
    return doc ? [{ doc, activityAt: record.savedAt }] : [];
  });
});
const counts = computed(() => Object.fromEntries(sectionOptions.map(option => [
  option.value, option.value === 'all' ? entries.value.length : entries.value.filter(item => item.doc.relative.startsWith(`${option.value}/`)).length
])));
const viewCounts = computed(() => ({ all: documents.length, bookmarks: bookmarks.value.length, recent: recent.value.length }));
const normalizeText = (value: string) => value.normalize('NFKC').toLocaleLowerCase('zh-CN');
const dateValue = (value: string | number | null | undefined) => {
  if (value === null || value === undefined) return 0;
  const timestamp = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
};
const stablePathOrder = (a: Entry, b: Entry) => a.doc.relative < b.doc.relative ? -1 : a.doc.relative > b.doc.relative ? 1 : 0;
const compareTitle = (a: Entry, b: Entry) => a.doc.title.localeCompare(b.doc.title, 'zh-CN', { numeric: true }) || stablePathOrder(a, b);
const filteredEntries = computed(() => {
  const terms = normalizeText(query.value).trim().split(/\s+/).filter(Boolean);
  return entries.value.filter(({ doc }) => {
    if (section.value !== 'all' && !doc.relative.startsWith(section.value + '/')) return false;
    const title = normalizeText(`${doc.title} ${doc.relative.split('/').pop()?.replace(/\.md$/i, '') ?? ''}`);
    return terms.every(term => title.includes(term));
  }).sort((a, b) => {
    if (sort.value === 'title') return compareTitle(a, b);
    if (sort.value === 'activity') return dateValue(b.activityAt) - dateValue(a.activityAt) || stablePathOrder(a, b);
    return dateValue(b.doc.updated) - dateValue(a.doc.updated) || stablePathOrder(a, b);
  });
});
const pageCount = computed(() => Math.max(1, Math.ceil(filteredEntries.value.length / pageSize)));
const pageEntries = computed(() => filteredEntries.value.slice((currentPage.value - 1) * pageSize, currentPage.value * pageSize));
watch([view, section, query, sort], () => { currentPage.value = 1; });
watch(pageCount, value => { currentPage.value = Math.min(currentPage.value, value); });

function goPage(page: number) {
  currentPage.value = Math.max(1, Math.min(pageCount.value, page));
  void nextTick(() => {
    results.value?.focus({ preventScroll: true });
    results.value?.scrollIntoView({ block: 'start' });
  });
}
function resetFilters() {
  query.value = '';
  section.value = 'all';
  applyFiltersToUrl();
}
function removeSaved(url: string) { removeBookmark(url); }
function confirmClearHistory() {
  clearHistory();
  confirmClear.value = false;
}
const progressValue = (value: number | undefined) => Math.max(0, Math.min(100, Math.round(value || 0)));
</script>

<template>
  <main class="document-center" aria-labelledby="document-center-title">
    <header class="center-hero">
      <p class="center-overline"><UiIcon name="book" :size="16" /> 知识库 · 文档中心</p>
      <div class="center-hero-content">
        <div>
          <h1 id="document-center-title">全部文档</h1>
          <p>按分类浏览技术知识，快速找到需要的文档，也可以继续上次的阅读。</p>
        </div>
        <div class="center-total"><strong>{{ documents.length }}</strong><span>篇文档</span></div>
      </div>
    </header>

    <div class="center-tabs" role="group" aria-label="文档视图">
      <button v-for="option in views" :key="option.value" type="button" :aria-pressed="view === option.value" :class="{ selected: view === option.value }" @click="changeView(option.value)">
        {{ option.label }} <span>{{ viewCounts[option.value] }}</span>
      </button>
    </div>

    <section class="center-filters" aria-label="文档筛选">
      <div class="center-controls">
        <label class="center-input">
          <span>标题筛选</span>
          <span class="search-field">
            <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg>
            <input v-model="query" type="search" autocomplete="off" placeholder="输入文档标题或文件名" />
          </span>
        </label>
        <div class="center-input center-sort">
          <label for="center-sort-select">排序方式</label>
          <UiSelect id="center-sort-select" v-model="sort" :options="sortOptions" label="排序方式" />
        </div>
      </div>
      <div class="center-sections" role="group" aria-label="文档分类">
        <button v-for="option in sectionOptions" :key="option.value" type="button" :aria-pressed="section === option.value" :class="{ selected: section === option.value }" @click="changeSection(option.value)">
          {{ option.label }} <span>{{ counts[option.value] }}</span>
        </button>
      </div>
      <p v-if="view !== 'all'" class="center-note">{{ view === 'recent' ? '阅读记录和进度' : '收藏' }}仅保存在当前浏览器，不会上传或跨设备同步。</p>
    </section>

    <section ref="results" tabindex="-1" class="center-results" aria-label="文档列表">
      <div class="results-heading">
        <p role="status" aria-live="polite">{{ view === 'all' ? '找到' : '显示' }} <strong>{{ filteredEntries.length }}</strong> 篇文档<span v-if="pageCount > 1"> · 第 {{ currentPage }} / {{ pageCount }} 页</span></p>
        <div v-if="view === 'recent' && recent.length" class="clear-controls">
          <template v-if="confirmClear">
            <span>确定清空本机记录？</span>
            <button type="button" class="text-control" @click="confirmClearHistory">确认清空</button>
            <button type="button" class="text-control" @click="confirmClear = false">取消</button>
          </template>
          <button v-else type="button" class="text-control" @click="confirmClear = true">清空记录</button>
        </div>
      </div>
      <div v-if="pageEntries.length" class="center-grid">
        <article v-for="entry in pageEntries" :key="entry.doc.url" class="document-card">
          <a class="card-main" :href="withBase(entry.doc.url)">
            <span class="card-topic">
              <UiIcon name="file" :size="16" />
              <span>{{ entry.doc.section }}</span>
              <UiIcon class="card-arrow" name="arrow" :size="16" />
            </span>
            <span class="card-title">{{ entry.doc.title }}</span>
            <span class="card-metadata">
              <span v-if="entry.doc.updated"><time :datetime="entry.doc.updated">{{ formatDocumentDate(entry.doc.updated) }}</time> 更新</span>
              <span v-else>暂无更新记录</span>
              <span v-if="entry.doc.readingMinutes">约 {{ entry.doc.readingMinutes }} 分钟</span>
            </span>
          </a>
          <div v-if="view === 'recent'" class="card-footer reading-footer">
            <div class="card-progress-wrap">
              <progress :value="progressValue(entry.progress)" max="100" :aria-label="`${entry.doc.title} 阅读进度`">{{ progressValue(entry.progress) }}%</progress>
              <span>{{ progressValue(entry.progress) }}%</span>
            </div>
            <a class="resume-link" :href="withBase(resumeUrl(entry.doc.url))">继续阅读 <UiIcon name="arrow" :size="15" /></a>
          </div>
          <div v-else-if="view === 'bookmarks'" class="card-footer bookmark-footer">
            <span>收藏于 {{ formatDocumentDate(entry.activityAt) }}</span>
            <button type="button" class="text-control" :aria-label="`取消收藏 ${entry.doc.title}`" @click="removeSaved(entry.doc.url)">取消收藏</button>
          </div>
        </article>
      </div>
      <div v-else class="center-empty">
        <UiIcon :name="view === 'recent' ? 'clock' : 'book'" :size="36" />
        <h2>{{ !entries.length ? (view === 'recent' ? '还没有阅读记录' : view === 'bookmarks' ? '还没有收藏的文档' : '暂无文档') : '没有符合条件的文档' }}</h2>
        <p>{{ !entries.length ? '打开一篇感兴趣的文档，开始你的知识积累。' : '试试其他标题关键词，或切换文档分类。' }}</p>
        <button v-if="!entries.length && view !== 'all'" type="button" class="empty-action" @click="changeView('all')">浏览全部文档</button>
        <button v-else-if="query || section !== 'all'" type="button" class="empty-action" @click="resetFilters">清除筛选</button>
      </div>
      <nav v-if="pageCount > 1" class="center-pagination" aria-label="文档列表分页">
        <button type="button" :disabled="currentPage === 1" @click="goPage(currentPage - 1)">上一页</button>
        <span>第 {{ currentPage }} / {{ pageCount }} 页</span>
        <button type="button" :disabled="currentPage === pageCount" @click="goPage(currentPage + 1)">下一页</button>
      </nav>
    </section>
  </main>
</template>

<style scoped>
.document-center {
  max-width: 1184px;
  min-width: 0;
  margin: 0 auto;
  padding: 48px 32px 80px;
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
  gap: 8px;
  color: var(--vp-c-brand-1);
  font-size: 13px;
  font-weight: 600;
}
.center-hero-content { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; margin-top: 16px; }
.center-hero h1 { margin-bottom: 8px; font-size: clamp(29px, 4vw, 38px); font-weight: 700; letter-spacing: -.035em; line-height: 1.35; }
.center-hero-content p { color: var(--vp-c-text-2); font-size: 15px; line-height: 1.75; }
.center-total { display: flex; align-items: baseline; gap: 7px; color: var(--vp-c-text-2); white-space: nowrap; font-size: 13px; }
.center-total strong { color: var(--vp-c-brand-1); font-size: 34px; font-variant-numeric: tabular-nums; font-weight: 700; line-height: 1.2; }
.center-tabs { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 28px 0 20px; padding-bottom: 12px; border-bottom: 1px solid var(--ms-border, var(--vp-c-divider)); }
.center-tabs button, .center-sections button, .center-pagination button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border: 1px solid transparent; border-radius: var(--ms-form-radius, 8px); font-size: 14px; font-weight: 500; line-height: var(--ms-form-line-height, 20px); padding: 8px var(--ms-form-padding, 12px); min-height: var(--ms-form-height, 44px); color: var(--vp-c-text-2); cursor: pointer; }
.center-tabs button span, .center-sections button span { font-size: 12px; font-variant-numeric: tabular-nums; }
.center-tabs button:hover, .center-sections button:hover { background: var(--vp-c-bg-soft); color: var(--vp-c-text-1); }
.center-tabs button.selected, .center-sections button.selected { color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); border-color: var(--vp-c-brand-1); }
.center-filters { display: grid; gap: 16px; margin-bottom: 24px; }
.center-controls { display: grid; grid-template-columns: minmax(0, 1fr) minmax(180px, 240px); gap: 16px; }
.center-input { display: grid; gap: 8px; min-width: 0; color: var(--vp-c-text-2); font-size: 13px; line-height: var(--ms-form-line-height, 20px); }
/* 搜索框与共享下拉组件保持同一高度和视觉边距。 */
.search-field { box-sizing: border-box; min-height: var(--ms-form-height, 44px); color: var(--vp-c-text-1); background-color: var(--ms-surface, var(--vp-c-bg)); border: 1px solid var(--ms-border, var(--vp-c-divider)); border-radius: var(--ms-form-radius, 8px); font: inherit; font-size: 14px; line-height: var(--ms-form-line-height, 20px); }
.search-field { display: flex; align-items: center; gap: 8px; padding-inline: var(--ms-form-padding, 12px); }
.search-field:focus-within { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.search-field svg { flex-shrink: 0; color: var(--vp-c-text-2); }
.search-field input { width: 100%; min-width: 0; flex: 1; padding: 10px 0; line-height: inherit; outline: none; }
.search-field input::placeholder { color: var(--vp-c-text-2); }
.center-sections { display: flex; flex-wrap: wrap; gap: 8px; }
.center-sections button { font-size: 13px; border-color: var(--ms-border, var(--vp-c-divider)); min-height: var(--ms-form-compact-height, 32px); padding-block: 4px; }
.center-note { color: var(--vp-c-text-2); font-size: 13px; line-height: 1.65; }
.center-results { scroll-margin-top: calc(var(--vp-nav-height) + 18px); outline: none; }
.results-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; min-height: 36px; margin: 0 0 12px; color: var(--vp-c-text-2); font-size: 14px; }
.results-heading strong { color: var(--vp-c-text-1); font-weight: 600; font-variant-numeric: tabular-nums; }
.clear-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
.text-control, .resume-link { display: inline-flex; align-items: center; justify-content: center; min-height: var(--ms-form-compact-height, 32px); line-height: var(--ms-form-line-height, 20px); }
.text-control { color: var(--vp-c-brand-1); font-size: 13px; cursor: pointer; padding: 4px 8px; white-space: nowrap; border-radius: var(--ms-form-radius, 8px); }
.text-control:hover { text-decoration: underline; text-underline-offset: 3px; }
.center-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.document-card { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--ms-border, var(--vp-c-divider)); border-radius: 12px; background: var(--ms-surface, var(--vp-c-bg)); }
.document-card:hover { border-color: var(--vp-c-brand-1); }
.card-main { display: flex; flex: 1; flex-direction: column; min-width: 0; padding: 16px; gap: 8px; border-radius: inherit; text-decoration: none; }
.card-topic { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 12px; line-height: var(--ms-form-line-height, 20px); color: var(--vp-c-brand-1); font-weight: 500; }
.card-topic > span { min-width: 0; overflow-wrap: anywhere; }
.card-topic svg { flex: none; }
.card-title { font-size: 16px; font-weight: 600; line-height: 1.6; overflow-wrap: anywhere; color: var(--vp-c-text-1); }
.card-main:hover .card-title { color: var(--vp-c-brand-1); }
.card-metadata { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; color: var(--vp-c-text-2); margin-top: auto; line-height: 1.7; font-variant-numeric: tabular-nums; }
.card-arrow { margin-inline-start: auto; color: var(--vp-c-text-2); }
.card-footer { margin: 0 16px; padding: 8px 0; border-top: 1px solid var(--ms-border, var(--vp-c-divider)); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; color: var(--vp-c-text-2); font-size: 12px; }
.card-progress-wrap { display: flex; flex: 1; min-width: min(120px, 100%); align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
.card-progress-wrap progress { width: 100%; min-width: 0; height: 5px; flex: 1; border: 0; border-radius: 5px; overflow: hidden; appearance: none; background: var(--vp-c-bg-soft); color: var(--vp-c-brand-1); }
.card-progress-wrap progress::-webkit-progress-bar { background: var(--vp-c-bg-soft); }
.card-progress-wrap progress::-webkit-progress-value { background: var(--vp-c-brand-1); }
.card-progress-wrap progress::-moz-progress-bar { background: var(--vp-c-brand-1); }
.resume-link { gap: 4px; color: var(--vp-c-brand-1); font-size: 13px; font-weight: 500; white-space: nowrap; }
.resume-link svg { flex: none; }
.center-empty { display: grid; place-items: center; text-align: center; padding: 48px 16px; gap: 12px; border: 1px dashed var(--ms-border, var(--vp-c-divider)); border-radius: 12px; color: var(--vp-c-text-2); }
.center-empty > svg { color: var(--vp-c-brand-1); }
.center-empty h2 { color: var(--vp-c-text-1); font-size: 18px; font-weight: 600; }
.center-empty p { font-size: 14px; line-height: 1.65; }
.empty-action { margin-top: 4px; min-height: var(--ms-form-height, 44px); padding: 8px 16px; border: 1px solid var(--vp-c-brand-1); color: var(--vp-c-brand-1); border-radius: var(--ms-form-radius, 8px); cursor: pointer; font-size: 14px; font-weight: 500; line-height: var(--ms-form-line-height, 20px); }
.empty-action:hover { background: var(--vp-c-brand-soft); }
.center-pagination { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 12px; padding-top: 24px; color: var(--vp-c-text-2); font-size: 13px; font-variant-numeric: tabular-nums; }
.center-pagination button { border-color: var(--ms-border, var(--vp-c-divider)); color: var(--vp-c-text-1); }
.center-pagination button:not(:disabled):hover { color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
.center-pagination button:disabled { opacity: .5; cursor: not-allowed; }
.document-center :is(a, button):focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
@media (max-width: 900px) { .center-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 600px) {
  .document-center { padding: 24px 16px 56px; }
  .center-hero { padding: 24px 20px; }
  .center-hero-content { align-items: flex-start; flex-direction: column; gap: 12px; }
  .center-total strong { font-size: 28px; }
  .center-tabs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 20px 0 16px; }
  .center-tabs button { min-width: 0; padding-inline: 4px; font-size: 13px; min-height: var(--ms-form-height, 44px); gap: 4px; flex-wrap: wrap; }
  .center-controls { grid-template-columns: 1fr; gap: 12px; }
  .center-grid { grid-template-columns: 1fr; }
  .center-sections button, .text-control, .resume-link { min-height: var(--ms-form-height, 44px); }
}
@media (max-width: 374px) {
  /* 小屏保留每个可切换视图的完整标题和计数，避免其中一个标签独自掉到下一行。 */
  .center-tabs button { flex-direction: column; justify-content: center; gap: 2px; }
}
</style>
