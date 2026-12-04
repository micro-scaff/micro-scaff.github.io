<script setup lang="ts">
/**
 * 差异对比界面：计算交给 Worker，主线程仅维护输入、任务状态和结果视图。
 * 长文件按固定行高渲染可见窗口，前后占位保留完整滚动高度；原始行号不随筛选改变。
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { MAX_DIFF_LENGTH, MAX_DIFF_LINES } from './diff.mjs';
import { DIFF_ROW_HEIGHT, formatDiffLine, getDiffLineColumns, getDiffWindow, getUnifiedRows } from './diff-viewport.mjs';

type Mode = 'json' | 'code';
type DiffKind = 'equal' | 'change' | 'add' | 'remove';
type Part = { text: string; changed: boolean };
type Line = { number: number; text: string; parts?: Part[] };
type DiffRow = { kind: DiffKind; left: Line | null; right: Line | null };
type Result = {
  rows: DiffRow[];
  added: number;
  removed: number;
  changed: number;
  identical: boolean;
  leftLineCount: number;
  rightLineCount: number;
};
type UnifiedRow = { kind: 'equal' | 'add' | 'remove'; leftNumber?: number; rightNumber?: number; line: Line };
type WorkerResponse = { ok: true; result: Result } | { ok: false; error: string };

const props = defineProps<{ active: boolean; fullscreen?: boolean }>();
const mode = ref<Mode>('json');
const before = ref('');
const after = ref('');
// The worker result is immutable; avoid proxying thousands of row objects.
const result = shallowRef<Result | null>(null);
const pending = ref(false);
const error = ref('');
const status = ref('');
const view = ref<'split' | 'unified'>('split');
const changesOnly = ref(false);
const resultScroller = ref<HTMLElement | null>(null);
const scrollTop = ref(0);
const viewportHeight = ref(560);
const TIMEOUT = 8000;
let worker: Worker | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let resizeObserver: ResizeObserver | undefined;

const comparedRows = computed(() => {
  const rows = result.value?.rows ?? [];
  return changesOnly.value ? rows.filter(row => row.kind !== 'equal') : rows;
});
const unifiedRows = computed<UnifiedRow[]>(() => getUnifiedRows(comparedRows.value));
const displayRowCount = computed(() => view.value === 'split' ? comparedRows.value.length : unifiedRows.value.length);
const virtualWindow = computed(() => getDiffWindow(displayRowCount.value, scrollTop.value, viewportHeight.value));
const visibleSplitRows = computed(() => comparedRows.value.slice(virtualWindow.value.start, virtualWindow.value.end));
const visibleUnifiedRows = computed(() => unifiedRows.value.slice(virtualWindow.value.start, virtualWindow.value.end));
const longestLine = computed(() => {
  let columns = 0;
  for (const row of comparedRows.value) {
    if (row.left) columns = Math.max(columns, getDiffLineColumns(row.left.text));
    if (row.right) columns = Math.max(columns, getDiffLineColumns(row.right.text));
  }
  return columns;
});
const hasLineEscapes = computed(() => comparedRows.value.some(row => [row.left, row.right].some(line => line && formatDiffLine(line.text) !== line.text)));

// The fixed row height and spacers together preserve the full result's scroll
// extent. Only a small window plus overscan is mounted, without paging.
// 隐藏恢复、窗口缩放和全屏切换都会改变可视高度，统一重新测量。
function measureViewport() {
  const element = resultScroller.value;
  if (!element || !element.clientHeight) return;
  const headerHeight = element.querySelector('thead')?.getBoundingClientRect().height ?? 0;
  viewportHeight.value = Math.max(DIFF_ROW_HEIGHT, element.clientHeight - headerHeight);
  scrollTop.value = element.scrollTop;
}
function onResultScroll(event: Event) {
  scrollTop.value = (event.currentTarget as HTMLElement).scrollTop;
}
function resetResultScroll() {
  scrollTop.value = 0;
  if (resultScroller.value) {
    resultScroller.value.scrollTop = 0;
    resultScroller.value.scrollLeft = 0;
  }
}

function stopWorker() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  worker?.terminate();
  worker = null;
  pending.value = false;
}
// 输入变化后立刻终止旧任务并移除旧结果，防止结果与当前输入不对应。
function invalidateResult() {
  stopWorker();
  result.value = null;
  error.value = '';
  status.value = '';
  resetResultScroll();
}
watch([before, after, mode], invalidateResult, { flush: 'sync' });
watch(() => props.active, (active) => {
  if (!active && pending.value) {
    stopWorker();
    status.value = '对比已取消，可继续修改内容或重新执行。';
  }
});
watch([view, changesOnly], resetResultScroll, { flush: 'sync' });
watch([view, changesOnly, () => props.fullscreen, () => props.active], measureViewport, { flush: 'post' });
watch(resultScroller, (element) => {
  resizeObserver?.disconnect();
  if (!element) return;
  measureViewport();
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(measureViewport);
    resizeObserver.observe(element);
  }
}, { flush: 'post' });

onMounted(() => {
  if (window.matchMedia('(max-width: 640px)').matches) view.value = 'unified';
  window.addEventListener('resize', measureViewport);
});
onBeforeUnmount(() => {
  stopWorker();
  resizeObserver?.disconnect();
  window.removeEventListener('resize', measureViewport);
});

function chooseMode(value: Mode) { mode.value = value; }
function swapInputs() {
  const content = before.value;
  before.value = after.value;
  after.value = content;
}
function clearInputs() {
  before.value = '';
  after.value = '';
  invalidateResult();
}
function sampleInputs() {
  if (mode.value === 'json') {
    before.value = JSON.stringify({
      name: 'Micro Scaff',
      version: 1,
      features: ['notes', 'tools'],
      settings: { theme: 'light', autosave: false },
      description: 'Developer workspace'
    }, null, 2);
    after.value = JSON.stringify({
      name: 'Micro Scaff',
      version: 2,
      features: ['notes', 'tools', 'diff'],
      settings: { theme: 'dark', autosave: true },
      language: 'zh-CN'
    }, null, 2);
  } else {
    before.value = [
      'function formatTitle(text) {',
      '  return text.trim();',
      '}',
      '',
      'const title = formatTitle(" Hello ");',
      'console.log(title);'
    ].join('\n');
    after.value = [
      'function formatTitle(text) {',
      '  return text.trim().toUpperCase();',
      '}',
      '',
      'const title = formatTitle(" Hello ");',
      'const message = title + "!";',
      'console.log(message);'
    ].join('\n');
  }
}

function compare() {
  stopWorker();
  result.value = null;
  error.value = '';
  status.value = '';
  resetResultScroll();
  if (before.value.length > MAX_DIFF_LENGTH || after.value.length > MAX_DIFF_LENGTH) {
    error.value = '单侧内容最多 ' + MAX_DIFF_LENGTH.toLocaleString('zh-CN') + ' 字符，请缩短内容后重试。';
    return;
  }
  try {
    const task = new Worker(new URL('./diff-worker.js', import.meta.url), { type: 'module' });
    worker = task;
    pending.value = true;
    status.value = '正在本地分析差异…';
    task.onmessage = (event: MessageEvent<WorkerResponse>) => {
      // An edit, tool switch or cancellation may have terminated this task.
      if (worker !== task) return;
      const data = event.data;
      stopWorker();
      status.value = '';
      if (data?.ok === true) {
        result.value = data.result;
      } else {
        error.value = data?.ok === false ? data.error : '对比结果无效，请重试。';
      }
    };
    task.onerror = () => {
      if (worker !== task) return;
      stopWorker();
      status.value = '';
      error.value = '无法启动本地对比任务，请重试。';
    };
    timer = setTimeout(() => {
      if (worker !== task) return;
      stopWorker();
      status.value = '';
      error.value = '对比超时，已停止处理。请缩短文本或拆分文件后重试。';
    }, TIMEOUT);
    task.postMessage({ before: before.value, after: after.value, mode: mode.value });
  } catch {
    stopWorker();
    status.value = '';
    error.value = '当前浏览器无法启动本地对比任务，请使用支持 Web Worker 的浏览器。';
  }
}
function cancel() {
  stopWorker();
  status.value = '对比已取消，可继续修改内容或重新执行。';
}
function lineParts(line: Line | null): Part[] {
  if (!line) return [];
  return line.parts?.length ? line.parts : [{ text: line.text, changed: false }];
}
function leftKind(row: DiffRow): 'equal' | 'remove' | 'empty' {
  return !row.left ? 'empty' : row.kind === 'equal' ? 'equal' : 'remove';
}
function rightKind(row: DiffRow): 'equal' | 'add' | 'empty' {
  return !row.right ? 'empty' : row.kind === 'equal' ? 'equal' : 'add';
}
</script>

<template>
  <div class="diff-workspace" :class="{ 'is-fullscreen': fullscreen }">
    <div class="diff-options">
      <div class="diff-mode">
        <div class="diff-mode-label">对比模式</div>
        <div class="diff-segment" role="group" aria-label="对比模式">
          <button type="button" :aria-pressed="mode === 'json'" @click="chooseMode('json')">JSON 对比</button>
          <button type="button" :aria-pressed="mode === 'code'" @click="chooseMode('code')">代码对比</button>
        </div>
      </div>
      <p class="diff-mode-hint">
        {{ mode === 'json' ? '校验并格式化 JSON，忽略对象键顺序和格式差异，保留数组元素顺序。' : '按原文逐行对比，保留空格、缩进及空行。' }}
      </p>
    </div>

    <div class="diff-input-grid">
      <div class="diff-field">
        <div class="diff-field-header">
          <label for="tool-diff-before"><span class="diff-file-dot old" aria-hidden="true"></span>原始内容</label>
          <span :class="{ 'over-limit': before.length > MAX_DIFF_LENGTH }">{{ before.length.toLocaleString('zh-CN') }} / {{ MAX_DIFF_LENGTH.toLocaleString('zh-CN') }}</span>
        </div>
        <textarea
          id="tool-diff-before"
          v-model="before"
          :aria-invalid="before.length > MAX_DIFF_LENGTH"
          :aria-describedby="before.length > MAX_DIFF_LENGTH ? 'diff-before-limit' : undefined"
          :placeholder="mode === 'json' ? '粘贴原始 JSON…' : '粘贴原始代码或文本…'"
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
          class="diff-editor"
        ></textarea>
        <p v-if="before.length > MAX_DIFF_LENGTH" id="diff-before-limit" class="diff-field-error">已超过字符上限，原文仍完整保留。请缩短后重试。</p>
      </div>
      <div class="diff-field">
        <div class="diff-field-header">
          <label for="tool-diff-after"><span class="diff-file-dot new" aria-hidden="true"></span>修改后的内容</label>
          <span :class="{ 'over-limit': after.length > MAX_DIFF_LENGTH }">{{ after.length.toLocaleString('zh-CN') }} / {{ MAX_DIFF_LENGTH.toLocaleString('zh-CN') }}</span>
        </div>
        <textarea
          id="tool-diff-after"
          v-model="after"
          :aria-invalid="after.length > MAX_DIFF_LENGTH"
          :aria-describedby="after.length > MAX_DIFF_LENGTH ? 'diff-after-limit' : undefined"
          :placeholder="mode === 'json' ? '粘贴修改后的 JSON…' : '粘贴修改后的代码或文本…'"
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
          class="diff-editor"
        ></textarea>
        <p v-if="after.length > MAX_DIFF_LENGTH" id="diff-after-limit" class="diff-field-error">已超过字符上限，原文仍完整保留。请缩短后重试。</p>
      </div>
    </div>

    <div class="diff-controls">
      <button type="button" class="diff-btn primary" :disabled="pending" @click="compare">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 7h16m-16 5h10m-10 5h16m-5-5 3-3m-3 3 3 3"/>
        </svg>
        {{ pending ? '对比中…' : '执行对比' }}
      </button>
      <button v-if="pending" class="diff-btn" type="button" @click="cancel">取消</button>
      <button type="button" class="diff-btn" @click="swapInputs">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4"/></svg>左右交换
      </button>
      <span class="diff-controls-spacer"></span>
      <button type="button" class="diff-btn ghost" @click="sampleInputs">填入示例</button>
      <button type="button" class="diff-btn ghost" @click="clearInputs">清空</button>
    </div>
    <p class="diff-input-hint">单侧最多 {{ MAX_DIFF_LENGTH.toLocaleString('zh-CN') }} 字符、{{ MAX_DIFF_LINES.toLocaleString('zh-CN') }} 行；所有对比操作在本地完成。</p>
    <p v-if="status" class="diff-status" role="status">{{ status }}</p>
    <p v-if="error" class="diff-error" role="alert">{{ error }}</p>

    <section v-if="result" class="diff-result" aria-label="对比结果">
      <div class="diff-result-header">
        <div class="diff-summary">
          <h3>对比结果</h3>
          <div v-if="result.identical" class="diff-identical" role="status"><span aria-hidden="true">✓</span> 两份内容一致</div>
          <div v-else class="diff-summary-counts" role="status">
            <span class="diff-added">+ {{ result.added.toLocaleString('zh-CN') }} 行新增</span>
            <span class="diff-removed">− {{ result.removed.toLocaleString('zh-CN') }} 行删除</span>
            <span v-if="result.changed" class="diff-changed">{{ result.changed.toLocaleString('zh-CN') }} 行修改</span>
          </div>
        </div>
        <div class="diff-view-controls">
          <label class="diff-check"><input v-model="changesOnly" type="checkbox">仅显示差异</label>
          <div class="diff-segment compact" role="group" aria-label="差异视图">
            <button type="button" :aria-pressed="view === 'split'" @click="view = 'split'">双栏</button>
            <button type="button" :aria-pressed="view === 'unified'" @click="view = 'unified'">单栏</button>
          </div>
        </div>
      </div>
      <div v-if="!result.identical || mode === 'json' || hasLineEscapes" class="diff-result-note">
        {{ mode === 'json' ? '行号对应格式化、排序后的 JSON。' : '' }}{{ !result.identical ? '修改行同时计入新增和删除。' : '' }}{{ hasLineEscapes ? '特殊换行符以转义形式显示，原文不变。' : '' }}
      </div>

      <div v-if="!comparedRows.length" class="diff-empty">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12 3 3 5-6"/></svg>
        <strong>{{ result.identical ? '没有差异' : '没有可显示的行' }}</strong>
        <span>{{ result.identical ? '两份内容一致。' : '恢复全部内容视图查看更多上下文。' }}</span>
      </div>

      <div v-else ref="resultScroller" class="diff-scroll" tabindex="0" role="region" :aria-label="view === 'split' ? '双栏对比结果，可滚动查看' : '单栏对比结果，可滚动查看'" :style="{ '--diff-row-height': DIFF_ROW_HEIGHT + 'px', '--diff-longest-line': longestLine }" @scroll.passive="onResultScroll">
        <table v-if="view === 'split'" class="diff-table split" aria-label="双栏差异" :aria-rowcount="displayRowCount + 1">
          <colgroup><col class="diff-col-num"><col><col class="diff-col-num"><col></colgroup>
          <thead><tr aria-rowindex="1">
            <th colspan="2" scope="colgroup"><span class="diff-file-dot old" aria-hidden="true"></span>原始内容 <small>{{ result.leftLineCount }} 行</small></th>
            <th colspan="2" scope="colgroup"><span class="diff-file-dot new" aria-hidden="true"></span>修改后的内容 <small>{{ result.rightLineCount }} 行</small></th>
          </tr></thead>
          <tbody>
            <tr v-if="virtualWindow.before" class="diff-spacer" aria-hidden="true" :style="{ height: virtualWindow.before + 'px' }"><td colspan="4"></td></tr>
            <tr v-for="(row, index) in visibleSplitRows" :key="virtualWindow.start + index" class="diff-data-row" :aria-rowindex="virtualWindow.start + index + 2">
              <td class="diff-line-number" :class="leftKind(row)">{{ row.left?.number ?? '' }}</td>
              <td class="diff-code-cell" :class="leftKind(row)">
                <div v-if="row.left" class="diff-line">
                  <span class="diff-line-marker" :aria-label="row.kind === 'equal' ? '未变化' : '删除'">{{ row.kind === 'equal' ? ' ' : '−' }}</span>
                  <code><span v-for="(part, partIndex) in lineParts(row.left)" :key="partIndex" :class="{ 'diff-inline-mark': row.kind === 'change' && part.changed }">{{ formatDiffLine(part.text) }}</span></code>
                </div>
              </td>
              <td class="diff-line-number diff-divider" :class="rightKind(row)">{{ row.right?.number ?? '' }}</td>
              <td class="diff-code-cell" :class="rightKind(row)">
                <div v-if="row.right" class="diff-line">
                  <span class="diff-line-marker" :aria-label="row.kind === 'equal' ? '未变化' : '新增'">{{ row.kind === 'equal' ? ' ' : '+' }}</span>
                  <code><span v-for="(part, partIndex) in lineParts(row.right)" :key="partIndex" :class="{ 'diff-inline-mark': row.kind === 'change' && part.changed }">{{ formatDiffLine(part.text) }}</span></code>
                </div>
              </td>
            </tr>
            <tr v-if="virtualWindow.after" class="diff-spacer" aria-hidden="true" :style="{ height: virtualWindow.after + 'px' }"><td colspan="4"></td></tr>
          </tbody>
        </table>
        <table v-else class="diff-table unified" aria-label="单栏差异" :aria-rowcount="displayRowCount + 1">
          <colgroup><col class="diff-col-num"><col class="diff-col-num"><col></colgroup>
          <thead><tr aria-rowindex="1"><th scope="col">旧</th><th scope="col">新</th><th scope="col">内容 <small>{{ result.leftLineCount }} → {{ result.rightLineCount }} 行</small></th></tr></thead>
          <tbody>
            <tr v-if="virtualWindow.before" class="diff-spacer" aria-hidden="true" :style="{ height: virtualWindow.before + 'px' }"><td colspan="3"></td></tr>
            <tr v-for="(row, index) in visibleUnifiedRows" :key="virtualWindow.start + index" class="diff-data-row" :aria-rowindex="virtualWindow.start + index + 2">
              <td class="diff-line-number" :class="row.kind">{{ row.leftNumber ?? '' }}</td>
              <td class="diff-line-number" :class="row.kind">{{ row.rightNumber ?? '' }}</td>
              <td class="diff-code-cell" :class="row.kind">
                <div class="diff-line">
                  <span class="diff-line-marker" :aria-label="row.kind === 'equal' ? '未变化' : row.kind === 'add' ? '新增' : '删除'">{{ row.kind === 'equal' ? ' ' : row.kind === 'add' ? '+' : '−' }}</span>
                  <code><span v-for="(part, partIndex) in lineParts(row.line)" :key="partIndex" :class="{ 'diff-inline-mark': row.kind !== 'equal' && part.changed }">{{ formatDiffLine(part.text) }}</span></code>
                </div>
              </td>
            </tr>
            <tr v-if="virtualWindow.after" class="diff-spacer" aria-hidden="true" :style="{ height: virtualWindow.after + 'px' }"><td colspan="3"></td></tr>
          </tbody>
        </table>
      </div>

      <div v-if="comparedRows.length" class="diff-scroll-note">
        <span>共 {{ displayRowCount.toLocaleString('zh-CN') }} {{ view === 'split' ? '个对齐行' : '行' }}</span>
        <span>连续滚动查看全部结果 · 长行支持左右滚动</span>
      </div>
    </section>

    <div v-else-if="!pending" class="diff-empty diff-placeholder" aria-label="等待对比">
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16M6 8h3m-3 4h3m6-4h3m-3 4h3m-3 4h3"/>
      </svg>
      <strong>差异结果将在这里展示</strong>
      <span>输入两份内容，点击执行对比查看逐行差异。</span>
    </div>
  </div>
</template>

<style scoped>
.diff-workspace {
  --diff-add-bg: var(--vp-c-green-soft, rgb(16 185 129 / 10%));
  --diff-remove-bg: var(--vp-c-red-soft, rgb(239 68 68 / 10%));
  --diff-add-text: var(--vp-c-green-1, #18794e);
  --diff-remove-text: var(--vp-c-red-1, #b42318);
  --diff-add-mark: color-mix(in srgb, var(--diff-add-text) 19%, transparent);
  --diff-remove-mark: color-mix(in srgb, var(--diff-remove-text) 19%, transparent);
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  color: var(--vp-c-text-1);
}
.diff-options {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  column-gap: 20px;
  row-gap: 10px;
}
.diff-mode { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.diff-mode-label { color: var(--vp-c-text-1); font-size: 14px; font-weight: 650; }
.diff-mode-hint { flex: 1 1 240px; color: var(--vp-c-text-2); font-size: 13px; line-height: 1.6; }
.diff-segment {
  display: inline-flex;
  max-width: 100%;
  padding: 4px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-radius-md, 10px);
  background: var(--tool-muted);
  gap: 4px;
}
.diff-segment button {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  min-height: var(--ms-form-height, 44px);
  padding: 8px 16px;
  border: 1px solid transparent;
  border-radius: 6px;
  color: var(--vp-c-text-2);
  font-size: 13px;
  font-weight: 600;
  line-height: var(--ms-form-line-height, 20px);
  white-space: nowrap;
  cursor: pointer;
}
.diff-segment button:hover { color: var(--vp-c-brand-1); }
.diff-segment button[aria-pressed="true"] {
  background: var(--tool-surface);
  border-color: var(--tool-border);
  color: var(--vp-c-brand-1);
}
.diff-segment.compact button { min-height: var(--ms-form-compact-height, 32px); padding: 4px 12px; }
.diff-input-grid {
  display: grid;
  grid-template-columns: repeat(2,minmax(0,1fr));
  gap: 16px;
  min-width: 0;
}
.diff-field { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.diff-field-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 8px; min-height: var(--ms-form-compact-height, 32px); line-height: var(--ms-form-line-height, 20px); }
.diff-field-header label { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; }
.diff-field-header > span { font-size: 12px; color: var(--vp-c-text-2); font-variant-numeric: tabular-nums; }
.diff-field-header > span.over-limit, .diff-field-error { color: var(--vp-c-danger-1); }
.diff-field-error { font-size: 13px; line-height: 1.5; }
.diff-file-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; background: var(--vp-c-text-3); }
.diff-file-dot.old { background: var(--vp-c-text-3); }
.diff-file-dot.new { background: var(--vp-c-brand-1); }
.diff-editor {
  height: 260px;
  min-height: 150px;
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  padding: 14px;
  color: var(--vp-c-text-1);
  background: var(--tool-surface);
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  font: 13px/1.7 var(--vp-font-family-mono);
  tab-size: 2;
}
.diff-editor::placeholder { color: var(--vp-c-text-3); }
.diff-editor[aria-invalid="true"] { border-color: var(--vp-c-danger-1); }
.diff-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.diff-controls-spacer { flex: 1 1 8px; }
.diff-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px solid var(--tool-border);
  background: var(--tool-surface);
  border-radius: var(--ms-form-radius, 8px);
  color: var(--vp-c-text-1);
  padding: 8px var(--ms-form-padding, 12px);
  min-height: var(--ms-form-height, 44px);
  font-size: 13px;
  font-weight: 600;
  line-height: var(--ms-form-line-height, 20px);
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 150ms, border-color 150ms, color 150ms;
}
.diff-btn > svg { flex: none; }
.diff-btn:hover:not(:disabled) { color: var(--vp-c-brand-1); border-color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
.diff-btn.primary { color: var(--vp-button-brand-text); background: var(--vp-button-brand-bg); border-color: var(--vp-button-brand-border); }
.diff-btn.primary:hover:not(:disabled) { color: var(--vp-button-brand-hover-text); background: var(--vp-button-brand-hover-bg); border-color: var(--vp-button-brand-hover-border); }
.diff-btn.ghost { background: transparent; border-color: transparent; color: var(--vp-c-text-2); }
.diff-btn:disabled { opacity: .5; cursor: not-allowed; }
.diff-workspace :is(button, textarea, input, [tabindex]):focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.diff-input-hint, .diff-status, .diff-error { font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
.diff-input-hint { color: var(--vp-c-text-2); margin-top: -8px; }
.diff-status, .diff-error { border-radius: var(--ms-radius-md, 8px); padding: 10px 14px; }
.diff-status { background: var(--tool-muted); color: var(--vp-c-text-2); }
.diff-error { color: var(--vp-c-danger-1); background: var(--vp-c-danger-soft); border: 1px solid var(--vp-c-danger-1); }
.diff-result {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-radius-lg, 12px);
  background: var(--tool-surface);
}
.diff-result-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 15px;
  border-bottom: 1px solid var(--tool-border);
  background: var(--tool-muted);
}
.diff-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; min-width: 0; line-height: var(--ms-form-line-height, 20px); }
.diff-summary h3 { font-size: 15px; font-weight: 650; }
.diff-summary-counts { display: flex; flex-wrap: wrap; gap: 6px 10px; font-size: 12px; font-variant-numeric: tabular-nums; font-weight: 600; }
.diff-added { color: var(--diff-add-text); }
.diff-removed { color: var(--diff-remove-text); }
.diff-changed { color: var(--vp-c-text-2); }
.diff-identical { display: flex; align-items: center; gap: 5px; font-size: 13px; color: var(--diff-add-text); font-weight: 600; }
.diff-view-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; min-width: 0; }
.diff-check { display: inline-flex; align-items: center; min-height: var(--ms-form-compact-height, 32px); gap: 8px; font-size: 13px; line-height: var(--ms-form-line-height, 20px); color: var(--vp-c-text-2); cursor: pointer; white-space: nowrap; }
.diff-check input { width: 16px; height: 16px; appearance: auto; accent-color: var(--vp-c-brand-1); }
.diff-result-note { padding: 7px 15px; background: var(--tool-surface); border-bottom: 1px solid var(--tool-border); color: var(--vp-c-text-2); font-size: 12px; line-height: 1.6; }
.diff-scroll { overflow: auto; overflow-anchor: none; max-height: min(650px, 72dvh); min-width: 0; }
.diff-workspace .diff-scroll:focus-visible { outline-offset: -2px; }
.diff-table {
  width: 100%;
  min-width: max(320px, calc(var(--diff-longest-line) * 1ch + 140px));
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
  color: var(--vp-c-text-1);
  font: 13px/20px var(--vp-font-family-mono);
}
.diff-table.split { min-width: max(560px, calc(var(--diff-longest-line) * 2ch + 174px)); }
.diff-table .diff-data-row { height: var(--diff-row-height); }
.diff-spacer > td { padding: 0; border: 0; line-height: 0; }
.diff-col-num { width: 48px; }
.diff-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--tool-muted);
  text-align: left;
  border-bottom: 1px solid var(--tool-border);
  white-space: nowrap;
  padding: 9px 12px;
  color: var(--vp-c-text-1);
  font-family: var(--vp-font-family-base);
  font-size: 12px;
  font-weight: 650;
}
.diff-table th small { margin-left: 6px; color: var(--vp-c-text-2); font-size: 12px; font-weight: 400; }
.diff-table th .diff-file-dot { margin-inline-end: 8px; vertical-align: middle; }
.diff-table.split thead th + th, .diff-divider { border-left: 1px solid var(--tool-border); }
.diff-line-number {
  padding: 4px 8px 4px 3px;
  text-align: right;
  background: var(--tool-muted);
  color: var(--vp-c-text-2);
  font: 12px/20px var(--vp-font-family-mono);
  font-variant-numeric: tabular-nums;
  vertical-align: top;
  user-select: none;
}
.diff-code-cell { padding: 4px 8px; vertical-align: top; font: 13px/20px var(--vp-font-family-mono); }
.diff-line-number.add, .diff-code-cell.add { background: var(--diff-add-bg); }
.diff-line-number.remove, .diff-code-cell.remove { background: var(--diff-remove-bg); }
.diff-line-number.add { color: var(--diff-add-text); }
.diff-line-number.remove { color: var(--diff-remove-text); }
.diff-line-marker {
  flex: 0 0 14px;
  user-select: none;
  line-height: inherit;
  white-space: pre;
}
.diff-code-cell.add .diff-line-marker { color: var(--diff-add-text); }
.diff-code-cell.remove .diff-line-marker { color: var(--diff-remove-text); }
.diff-code-cell.empty, .diff-line-number.empty { background: var(--tool-muted); opacity: .65; }
.diff-line { display: flex; align-items: flex-start; min-height: 20px; gap: 4px; }
.diff-line code { min-width: 0; flex: 1; font: inherit; white-space: pre; tab-size: 2; color: var(--vp-c-text-1); }
.diff-code-cell.add .diff-inline-mark { background: var(--diff-add-mark, var(--diff-add-bg)); border-radius: 2px; }
.diff-code-cell.remove .diff-inline-mark { background: var(--diff-remove-mark, var(--diff-remove-bg)); border-radius: 2px; }
.diff-scroll-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 15px;
  border-top: 1px solid var(--tool-border);
  background: var(--tool-muted);
  font-size: 12px;
  line-height: 1.5;
  color: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}
.diff-empty { padding: 32px 16px; display: grid; gap: 6px; justify-items: center; text-align: center; color: var(--vp-c-text-2); }
.diff-empty svg { color: var(--vp-c-brand-1); margin-bottom: 4px; }
.diff-empty strong { font-size: 14px; font-weight: 600; color: var(--vp-c-text-1); }
.diff-empty > span { font-size: 13px; line-height: 1.6; }
.diff-placeholder { border: 1px dashed var(--tool-border); border-radius: var(--ms-radius-lg, 12px); background: var(--tool-muted); min-height: 142px; align-content: center; }
.diff-workspace.is-fullscreen { flex: 1 0 auto; min-height: 0; }
.diff-workspace.is-fullscreen .diff-editor { height: clamp(160px, 23dvh, 340px); }
.diff-workspace.is-fullscreen .diff-result { flex: 1 1 auto; min-height: 220px; }
.diff-workspace.is-fullscreen .diff-scroll { flex: 1 1 auto; max-height: 76dvh; min-height: 160px; }

@media (max-width: 640px) {
  .diff-workspace { gap: 12px; }
  .diff-input-grid { grid-template-columns: minmax(0,1fr); gap: 12px; }
  .diff-editor, .diff-workspace.is-fullscreen .diff-editor { height: 190px; font-size: 16px; }
  .diff-controls-spacer { display: none; }
  .diff-result-header, .diff-scroll-note { padding: 10px 12px; }
  .diff-view-controls { gap: 8px; }
  .diff-segment.compact button, .diff-check { min-height: var(--ms-form-height, 44px); }
  .diff-scroll { max-height: 60dvh; }
  .diff-workspace.is-fullscreen .diff-scroll { max-height: 60dvh; }
}
@media (pointer: coarse) {
  .diff-segment.compact button, .diff-check { min-height: var(--ms-form-height, 44px); }
}
@media (prefers-reduced-motion: reduce) {
  .diff-btn { transition: none; }
}
</style>
