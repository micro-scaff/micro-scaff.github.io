<script setup lang="ts">
/**
 * Markdown 记事工作区：编辑内容经防抖写入本地草稿，切换文件前立即保存。
 * 文件列表、当前编辑和预览分开维护；存储异常通过界面提示，避免把失败误认为已保存。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vitepress';
import UiIcon from '../UiIcon.vue';
import SafeMarkdown from './SafeMarkdown.vue';
import { MAX_MARKDOWN_LENGTH } from './utilities.mjs';
import {
  DRAFT_STORAGE_KEY, MAX_DRAFTS, MAX_DRAFT_NAME_LENGTH, emptyDraftState,
  loadDraftState, saveDraftState, createDraft, upsertDraft, removeDraft, markdownFilename
} from './markdown-drafts.mjs';

type Draft = { id: string; name: string; content: string; createdAt: string; updatedAt: string };
type DraftState = { activeId: string | null; drafts: Draft[] };
type Confirmation = { kind: 'delete' | 'clear' | 'sample'; id: string; filename: string };

const props = defineProps<{ active: boolean; fullscreen?: boolean }>();
const emit = defineEmits<{ copy: [content: string] }>();
const router = useRouter();
const state = ref<DraftState>(emptyDraftState());
const working = ref<Draft | null>(null);
const ready = ref(false);
const saveError = ref('');
const message = ref('');
const query = ref('');
const historyOpen = ref(false);
const confirmation = ref<Confirmation | null>(null);
const cancelButton = ref<HTMLButtonElement | null>(null);
const nameInput = ref<HTMLInputElement | null>(null);
const contentInput = ref<HTMLTextAreaElement | null>(null);
const historyList = ref<HTMLUListElement | null>(null);
let returnFocus: HTMLElement | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let previousRouteGuard: typeof router.onBeforeRouteChange;
let routeGuard: typeof router.onBeforeRouteChange;

const storedDraft = computed(() => state.value.drafts.find(draft => draft.id === working.value?.id));
const dirty = computed(() => {
  const draft = working.value;
  if (!draft) return false;
  const stored = storedDraft.value;
  return stored ? stored.name !== draft.name || stored.content !== draft.content : Boolean(draft.name || draft.content);
});
const filename = computed(() => working.value ? getFilename(working.value) : '');
const historyEntries = computed(() => state.value.drafts.map(draft => ({
  ...draft, filename: getFilename(draft), displayTime: formatTime(draft.updatedAt)
})));
const visibleDrafts = computed(() => {
  const term = query.value.trim().toLocaleLowerCase('zh-CN');
  return historyEntries.value.filter(draft => !term || draft.filename.toLocaleLowerCase('zh-CN').includes(term));
});
const saveLabel = computed(() => {
  if (!ready.value) return '正在读取本地文件…';
  if (saveError.value) return '本次暂存失败';
  if (dirty.value) return '正在等待暂存…';
  if (storedDraft.value) return `已暂存 · ${formatTime(storedDraft.value.updatedAt)}`;
  return '尚未暂存';
});
const confirmationText = computed(() => {
  if (!confirmation.value) return '';
  if (confirmation.value.kind === 'delete') return `删除「${confirmation.value.filename}」？此文件将从本地历史中移除。`;
  if (confirmation.value.kind === 'clear') return '清空当前文件的正文？文件名和历史中的其他文件会保留。';
  return '用示例替换当前正文？当前正文将被覆盖。';
});
const sample = [
  '# 开发笔记', '', '用 **Markdown** 整理技术知识。', '', '## 今日计划', '',
  '- [x] 阅读文档', '- [ ] 整理代码示例', '', '> 保持好奇，记录实践。', '',
  '```js', 'const greeting = "Hello, Micro Scaff!";', '```', '',
  '| 技术 | 用途 |', '| --- | --- |', '| Vue | UI 组件 |', '| Vite | 前端构建 |'
].join('\n');

function getFilename(draft: Draft) {
  return markdownFilename(draft.name, draft.content, new Date(draft.createdAt));
}
function formatTime(date: string) {
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(date));
}
function reportError(error: unknown) {
  message.value = '';
  saveError.value = error instanceof Error && error.message ? error.message : '无法访问浏览器本地存储。';
}
function cancelTimer() {
  if (saveTimer !== undefined) clearTimeout(saveTimer);
  saveTimer = undefined;
}
function activate(draft: Draft) {
  cancelTimer();
  confirmation.value = null;
  working.value = { ...draft };
}

// 读取最新状态再按 ID 更新，避免切换记录时把同浏览器其他文件覆盖掉。
function persistCurrent(force = false): boolean {
  cancelTimer();
  if (!ready.value || !working.value) return true;
  if (!force && !dirty.value) return true;
  try {
    const storage = window.localStorage;
    const latest = loadDraftState(storage);
    const next = upsertDraft(latest, working.value);
    state.value = saveDraftState(storage, next);
    saveError.value = '';
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}
function manualSave() {
  if (persistCurrent(true)) message.value = '当前文件已暂存。';
}
function newFile() {
  if (!persistCurrent()) return;
  try {
    const storage = window.localStorage;
    const latest = loadDraftState(storage);
    const draft = createDraft();
    state.value = saveDraftState(storage, upsertDraft(latest, draft));
    activate(draft);
    query.value = '';
    historyOpen.value = false;
    saveError.value = '';
    message.value = '已新建文件，可以输入文件名和正文。';
    void nextTick(() => nameInput.value?.focus());
  } catch (error) {
    reportError(error);
  }
}
function openFile(id: string, event: MouseEvent) {
  // Keep the picker open and retain its focus: moving focus to the name input
  // would scroll the page, and collapsing the mobile picker would shift the
  // entire editor when switching an existing file.
  if (working.value?.id === id) return;

  const scrollTop = historyList.value?.scrollTop;
  const button = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;
  const hadFocus = button !== null && document.activeElement === button;
  if (!persistCurrent()) return;
  try {
    const storage = window.localStorage;
    const latest = loadDraftState(storage);
    const target = latest.drafts.find((draft: Draft) => draft.id === id);
    if (!target) {
      state.value = latest;
      message.value = '该文件已不在本地历史中。';
      return;
    }
    const next = saveDraftState(storage, { ...latest, activeId: id });
    // Merely changing the active file does not change the history contents.
    // Retain the existing array when possible instead of rebuilding all rows.
    const historyChanged = next.drafts.length !== state.value.drafts.length ||
      next.drafts.some((draft: Draft, index: number) => {
        const previous = state.value.drafts[index];
        return !previous || draft.id !== previous.id || draft.name !== previous.name ||
          draft.content !== previous.content || draft.createdAt !== previous.createdAt ||
          draft.updatedAt !== previous.updatedAt;
      });
    if (historyChanged) state.value.drafts = next.drafts;
    state.value.activeId = next.activeId;
    activate(target);
    saveError.value = '';
    message.value = '';
    void nextTick(() => {
      // A save during the switch may change the order by updatedAt. Keep the
      // list's scroll position and restore a moved button without scrolling.
      if (historyList.value && scrollTop !== undefined) historyList.value.scrollTop = scrollTop;
      if (hadFocus && button?.isConnected &&
          (document.activeElement === document.body || document.activeElement === null)) {
        button.focus({ preventScroll: true });
      }
    });
  } catch (error) {
    reportError(error);
  }
}
function requestConfirmation(kind: Confirmation['kind'], draft = working.value) {
  if (!draft) return;
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  confirmation.value = { kind, id: draft.id, filename: getFilename(draft) };
  void nextTick(() => cancelButton.value?.focus());
}
function cancelConfirmation() {
  confirmation.value = null;
  void nextTick(() => { if (returnFocus?.isConnected) returnFocus.focus(); else nameInput.value?.focus(); });
}
function deleteFile(id: string) {
  const isCurrent = working.value?.id === id;
  // 不因删除其他文件而丢弃当前尚未保存的编辑；删除也可以在空间不足时释放配额。
  if (isCurrent) cancelTimer();
  try {
    const storage = window.localStorage;
    const latest = loadDraftState(storage);
    state.value = saveDraftState(storage, removeDraft(latest, id));
    if (isCurrent) {
      const next = state.value.drafts.find(draft => draft.id === state.value.activeId);
      activate(next ?? createDraft());
    }
    saveError.value = '';
    message.value = '文件已删除。';
    if (!isCurrent) persistCurrent();
    void nextTick(() => nameInput.value?.focus());
  } catch (error) {
    reportError(error);
  }
}
function confirmAction() {
  const action = confirmation.value;
  confirmation.value = null;
  if (!action) return;
  if (action.kind === 'delete') { deleteFile(action.id); return; }
  if (working.value?.id !== action.id) return;
  working.value.content = action.kind === 'clear' ? '' : sample;
  persistCurrent(true);
  void nextTick(() => contentInput.value?.focus());
}
function clearContent() {
  if (working.value?.content) requestConfirmation('clear');
}
function fillSample() {
  if (!working.value) return;
  if (working.value.content) requestConfirmation('sample');
  else working.value.content = sample;
}

function exportMarkdown() {
  const draft = working.value;
  if (!draft) return;
  persistCurrent();
  const blob = new Blob([draft.content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = getFilename(draft);
  document.body.appendChild(link);
  try {
    link.click();
    message.value = `已发起下载：${link.download}`;
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

watch(() => [working.value?.id, working.value?.name, working.value?.content], () => {
  cancelTimer();
  if (!ready.value) return;
  message.value = '';
  if (!dirty.value) { saveError.value = ''; return; }
  saveTimer = setTimeout(() => persistCurrent(), 800);
}, { flush: 'sync' });
watch(() => props.active, active => {
  if (!active) persistCurrent();
});

function flushOnHide() { if (document.visibilityState === 'hidden') persistCurrent(); }
function flushOnLeave() { persistCurrent(); }
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value && !persistCurrent()) { event.preventDefault(); event.returnValue = ''; }
}
function onStorage(event: StorageEvent) {
  // Refresh the list across tabs only when that cannot overwrite unsaved editor input.
  if ((event.key !== DRAFT_STORAGE_KEY && event.key !== null) || dirty.value) return;
  try {
    const latest = loadDraftState(window.localStorage);
    const current = latest.drafts.find((draft: Draft) => draft.id === working.value?.id);
    const previous = storedDraft.value;
    state.value = latest;
    if (current) activate(current);
    else if (previous) {
      const next = latest.drafts.find((draft: Draft) => draft.id === latest.activeId);
      activate(next ?? createDraft());
    }
    saveError.value = '';
  } catch (error) { reportError(error); }
}

onMounted(() => {
  try {
    state.value = loadDraftState(window.localStorage);
    const previous = state.value.drafts.find(draft => draft.id === state.value.activeId) ?? state.value.drafts[0];
    activate(previous ?? createDraft());
  } catch (error) {
    activate(createDraft());
    reportError(error);
  }
  ready.value = true;
  window.addEventListener('pagehide', flushOnLeave);
  window.addEventListener('beforeunload', beforeUnload);
  window.addEventListener('storage', onStorage);
  document.addEventListener('visibilitychange', flushOnHide);
  previousRouteGuard = router.onBeforeRouteChange;
  routeGuard = async to => {
    if (dirty.value && !persistCurrent() && !window.confirm('当前 Markdown 暂存失败，离开将丢失尚未保存的编辑。确定离开吗？')) return false;
    return previousRouteGuard?.(to);
  };
  router.onBeforeRouteChange = routeGuard;
});
onBeforeUnmount(() => {
  persistCurrent();
  window.removeEventListener('pagehide', flushOnLeave);
  window.removeEventListener('beforeunload', beforeUnload);
  window.removeEventListener('storage', onStorage);
  document.removeEventListener('visibilitychange', flushOnHide);
  if (router.onBeforeRouteChange === routeGuard) router.onBeforeRouteChange = previousRouteGuard;
});
</script>

<template>
  <div class="markdown-workspace" :class="{ 'is-fullscreen': fullscreen }" @keydown.ctrl.s.prevent="manualSave" @keydown.meta.s.prevent="manualSave" @keydown.esc="confirmation && cancelConfirmation()">
    <aside class="md-history" aria-labelledby="md-history-title">
      <div class="md-history-header">
        <div class="md-history-heading">
          <UiIcon name="history" :size="18" />
          <h3 id="md-history-title">历史文件</h3>
          <span class="md-history-count">{{ state.drafts.length }}</span>
        </div>
        <button type="button" class="md-btn md-btn-new" :disabled="!ready || state.drafts.length >= MAX_DRAFTS" @click="newFile">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          新建
        </button>
        <button type="button" class="md-btn md-btn-toggle" :aria-expanded="historyOpen" aria-controls="md-history-content" @click="historyOpen = !historyOpen">{{ historyOpen ? '收起' : '展开' }}</button>
      </div>
      <div id="md-history-content" class="md-history-content" :class="{ 'is-expanded': historyOpen }">
        <label for="md-history-search" class="md-sr-only">查找历史文件</label>
        <div class="md-history-search">
          <UiIcon name="search" :size="16" />
          <input id="md-history-search" v-model="query" type="search" placeholder="搜索文件名" autocomplete="off"/>
        </div>
        <ul ref="historyList" class="md-history-list">
          <li v-for="draft in visibleDrafts" :key="draft.id" class="md-history-item" :class="{ 'is-current': working?.id === draft.id }">
            <button type="button" class="md-file-link" :aria-pressed="working?.id === draft.id" :title="draft.filename" @click="openFile(draft.id, $event)">
              <UiIcon name="file" :size="18"/>
              <span class="md-file-copy">
                <span class="md-file-name">{{ draft.filename }}</span>
                <span class="md-file-time">{{ draft.displayTime }}</span>
              </span>
            </button>
            <button type="button" class="md-delete" :aria-label="'删除 ' + draft.filename" title="删除文件" @click="requestConfirmation('delete', draft)">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v6m4-6v6"/></svg>
            </button>
          </li>
        </ul>
        <div v-if="!visibleDrafts.length" class="md-history-empty">
          <UiIcon name="file" :size="26"/>
          <p>{{ query.trim() ? '没有匹配的文件' : '暂无历史文件' }}</p>
          <span>{{ query.trim() ? '试试其他文件名。' : '输入正文后自动创建记录，也可以点击新建。' }}</span>
        </div>
        <p class="md-history-note">已保存 {{ state.drafts.length }} / {{ MAX_DRAFTS }} 份<span v-if="state.drafts.length >= MAX_DRAFTS"> · 已达上限，请导出后删除不再需要的文件。</span></p>
      </div>
    </aside>

    <div class="md-workspace-main">
      <div v-if="!ready || !working" class="md-loading" role="status">正在读取本地文件…</div>
      <template v-else>
        <div class="md-file-toolbar">
          <label for="md-file-name">文件名</label>
          <input id="md-file-name" ref="nameInput" v-model="working.name" type="text" :maxlength="MAX_DRAFT_NAME_LENGTH" placeholder="未命名（可自定义）" autocomplete="off" aria-describedby="md-filename-preview" />
          <div class="md-save-status" :class="{ 'is-error': saveError, 'is-saved': !dirty && storedDraft && !saveError }" role="status">
            <UiIcon :name="!dirty && storedDraft && !saveError ? 'check' : 'clock'" :size="16"/>
            <span>{{ saveLabel }}</span>
          </div>
          <span id="md-filename-preview" class="md-filename-preview" :title="'导出文件名：' + filename">导出文件名：{{ filename }}</span>
        </div>
        <div v-if="confirmation" class="md-confirmation" role="group" aria-label="确认操作">
          <p>{{ confirmationText }}</p>
          <div class="md-confirmation-actions">
            <button ref="cancelButton" type="button" class="md-btn" @click="cancelConfirmation">取消</button>
            <button type="button" class="md-btn md-btn-danger" @click="confirmAction">
              {{ confirmation.kind === 'delete' ? '确认删除' : confirmation.kind === 'clear' ? '确认清空' : '确认替换' }}
            </button>
          </div>
        </div>
        <div v-if="saveError" class="md-error" role="alert">
          <strong>本地暂存失败</strong>
          <p>{{ saveError }} 当前内容仍可编辑、复制及导出，请先导出备份。</p>
        </div>
        <div class="md-editor-grid">
          <div class="md-editor-field">
            <div class="md-field-heading">
              <label for="tool-markdown-input">Markdown 原文</label>
              <span>{{ working.content.length.toLocaleString() }} / {{ MAX_MARKDOWN_LENGTH.toLocaleString() }}</span>
            </div>
            <textarea id="tool-markdown-input" ref="contentInput" v-model="working.content" :maxlength="MAX_MARKDOWN_LENGTH" class="markdown-editor" placeholder="输入 # 标题 开始编写" spellcheck="false"/>
          </div>
          <div class="md-editor-field">
            <div class="md-field-heading"><span class="md-field-label">实时预览</span><span class="md-live">实时</span></div>
            <div class="toolbox-markdown-preview" aria-label="Markdown 实时预览">
              <SafeMarkdown v-if="working.content.trim()" :markdown="working.content"/>
              <p v-else class="md-preview-empty">Markdown 渲染结果将显示在这里。</p>
            </div>
          </div>
        </div>
        <div class="md-controls">
          <button type="button" class="md-btn md-btn-primary" @click="exportMarkdown">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/></svg>
            导出 .md
          </button>
          <button type="button" class="md-btn" @click="manualSave">立即暂存</button>
          <button type="button" class="md-btn" :disabled="!working.content" @click="emit('copy', working.content)">复制 Markdown</button>
          <span class="md-spacer"/>
          <button type="button" class="md-btn md-btn-ghost" @click="fillSample">填入示例</button>
          <button type="button" class="md-btn md-btn-ghost" :disabled="!working.content" @click="clearContent">清空正文</button>
        </div>
        <div class="md-workspace-feedback">
          <p class="md-workspace-hint" :class="{ 'is-obscured': message }" :aria-hidden="message ? true : undefined">编辑后约 800ms 自动暂存，更换文件前会立即保存。导出保留 Markdown 原文，HTML 仅作为文本预览，图片和链接不会主动加载。</p>
          <p class="md-message" :class="{ 'has-message': message }" role="status" :title="message || undefined">{{ message }}</p>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.markdown-workspace {
  display: grid;
  grid-template-columns: 216px minmax(0, 1fr);
  align-items: start;
  gap: 20px;
  min-width: 0;
}
.md-history {
  min-width: 0;
  border: 1px solid var(--tool-border);
  background: var(--tool-muted);
  border-radius: var(--ms-radius-md, 12px);
}
.md-history-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px;
}
.md-history-heading { display: flex; align-items: center; gap: 6px; flex: 1 0 auto; min-width: 0; }
.md-history-heading > svg { flex: none; color: var(--vp-c-brand-1); }
.md-history-heading h3 { font-size: 14px; font-weight: 650; white-space: nowrap; }
.md-history-count { font-size: 12px; font-weight: 600; color: var(--vp-c-text-2); font-variant-numeric: tabular-nums; }
.md-history-content { padding: 0 8px 12px; }
.md-history-search { display: flex; align-items: center; gap: 8px; min-height: var(--ms-form-height, 44px); box-sizing: border-box; margin: 0 4px 10px; padding: 0 var(--ms-form-padding, 12px); border: 1px solid var(--tool-border); border-radius: var(--ms-form-radius, 8px); background: var(--tool-surface); color: var(--vp-c-text-2); }
.md-history-search > svg { flex: none; }
.md-history-search input { width: 100%; min-width: 0; min-height: calc(var(--ms-form-height, 44px) - 2px); color: var(--vp-c-text-1); font-size: 14px; line-height: var(--ms-form-line-height, 20px); }
.md-history-search:focus-within { border-color: var(--vp-c-brand-1); box-shadow: 0 0 0 2px var(--vp-c-brand-soft); }
.md-history-search input:focus { outline: none; }
.md-history-list { display: grid; gap: 4px; max-height: 430px; overflow-y: auto; margin: 0; padding: 0; list-style: none; scrollbar-width: thin; overflow-anchor: none; }
.md-history-item { display: flex; align-items: center; gap: 0; min-width: 0; border: 1px solid transparent; border-radius: 8px; transition: background-color 150ms, border-color 150ms; }
.md-history-item.is-current { border-color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
.md-history-item:hover { background: var(--vp-c-brand-soft); }
.md-file-link { display: flex; align-items: center; gap: 7px; flex: 1; min-width: 0; min-height: 60px; padding: 10px 4px 10px 8px; text-align: left; cursor: pointer; border-radius: 7px; }
.md-file-link > svg { flex: none; color: var(--vp-c-text-2); }
.md-history-item.is-current .md-file-link > svg { color: var(--vp-c-brand-1); }
.md-file-copy { display: grid; gap: 4px; min-width: 0; }
.md-file-name { color: var(--vp-c-text-1); font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; font-weight: 550; }
.md-history-item.is-current .md-file-name { color: var(--vp-c-brand-1); }
.md-file-time { font-size: 12px; line-height: 1.4; font-variant-numeric: tabular-nums; color: var(--vp-c-text-2); }
.md-delete { flex: none; width: var(--ms-form-height, 44px); min-height: var(--ms-form-height, 44px); display: grid; place-items: center; cursor: pointer; color: var(--vp-c-text-2); border-radius: var(--ms-form-radius, 8px); }
.md-delete:hover { color: var(--vp-c-danger-1); background: var(--vp-c-danger-soft); }
.md-history-empty { display: grid; justify-items: center; gap: 6px; padding: 22px 12px; text-align: center; color: var(--vp-c-text-2); font-size: 12px; line-height: 1.6; }
.md-history-empty > svg { color: var(--vp-c-brand-1); margin-bottom: 4px; }
.md-history-empty p { font-size: 13px; font-weight: 600; color: var(--vp-c-text-1); }
.md-history-note { padding: 10px 4px 0; font-size: 12px; color: var(--vp-c-text-2); line-height: 1.6; }
.md-workspace-main { display: grid; gap: 16px; min-width: 0; }
/* 文件名和暂存状态共享同一网格行，标签与导出提示各占独立行，不依赖固定 margin 对齐。 */
.md-file-toolbar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(180px, max-content);
  grid-template-areas: "label label" "name status" "preview preview";
  gap: 6px 12px;
  align-items: stretch;
  min-width: 0;
}
.md-file-toolbar > label { grid-area: label; }
.md-file-toolbar > label, .md-field-heading label, .md-field-label { font-size: 14px; font-weight: 650; color: var(--vp-c-text-1); line-height: var(--ms-form-line-height, 20px); }
.md-file-toolbar > input {
  grid-area: name;
  box-sizing: border-box;
  min-height: var(--ms-form-height, 44px);
  padding: 8px var(--ms-form-padding, 12px);
  width: 100%;
  min-width: 0;
  font-size: 14px;
  line-height: var(--ms-form-line-height, 20px);
  color: var(--vp-c-text-1);
  border: 1px solid var(--tool-border);
  background: var(--tool-surface);
  border-radius: var(--ms-form-radius, 8px);
}
.md-filename-preview { grid-area: preview; min-width: 0; font-size: 12px; line-height: 1.5; color: var(--vp-c-text-2); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.md-save-status {
  grid-area: status;
  display: flex;
  box-sizing: border-box;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: var(--ms-form-height, 44px);
  min-width: 0;
  color: var(--vp-c-text-2);
  border: 1px solid var(--tool-border);
  background: var(--tool-muted);
  border-radius: var(--ms-form-radius, 8px);
  padding: 8px var(--ms-form-padding, 12px);
  font-size: 13px;
  line-height: var(--ms-form-line-height, 20px);
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.md-save-status > svg { flex: none; }
.md-save-status.is-saved { color: var(--vp-c-brand-1); }
.md-save-status.is-error { color: var(--vp-c-danger-1); background: var(--vp-c-danger-soft); border-color: transparent; }
.md-editor-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; align-items: start; }
.md-editor-field { display: grid; gap: 8px; min-width: 0; }
.md-field-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; min-height: var(--ms-form-compact-height, 32px); line-height: var(--ms-form-line-height, 20px); }
.md-field-heading > span:not(.md-field-label) { font-size: 12px; color: var(--vp-c-text-2); font-variant-numeric: tabular-nums; }
.md-field-heading > span.md-live { color: var(--vp-c-brand-1); }
.markdown-editor, .toolbox-markdown-preview { box-sizing: border-box; min-width: 0; width: 100%; min-height: 420px; height: 420px; overflow: auto; border: 1px solid var(--tool-border); border-radius: var(--ms-form-radius, 8px); color: var(--vp-c-text-1); }
.markdown-editor { display: block; resize: vertical; background: var(--tool-surface); padding: 14px; font-family: var(--vp-font-family-mono); font-size: 14px; line-height: 1.75; }
.toolbox-markdown-preview { background: var(--tool-muted); padding: 14px; }
.md-preview-empty { padding: 8px; text-align: center; color: var(--vp-c-text-2); font-size: 13px; line-height: 1.7; }
.md-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.md-spacer { flex: 1; }
.md-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: var(--ms-form-height, 44px); padding: 8px var(--ms-form-padding, 12px); border: 1px solid var(--tool-border); border-radius: var(--ms-form-radius, 8px); white-space: nowrap; font-size: 13px; line-height: var(--ms-form-line-height, 20px); font-weight: 600; color: var(--vp-c-text-1); background: var(--tool-surface); cursor: pointer; transition: color 150ms, background-color 150ms, border-color 150ms; }
.md-btn > svg { flex: none; }
.md-btn:hover:not(:disabled) { border-color: var(--vp-c-brand-1); color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
.md-btn:disabled { opacity: .5; cursor: not-allowed; }
.md-btn-primary { color: var(--vp-button-brand-text); background: var(--vp-button-brand-bg); border-color: transparent; }
.md-btn-primary:hover:not(:disabled) { background: var(--vp-button-brand-hover-bg); color: var(--vp-button-brand-hover-text); border-color: transparent; }
.md-btn-new { padding-inline: 8px; color: var(--vp-c-brand-1); }
.md-btn-ghost { color: var(--vp-c-text-2); border-color: transparent; background: transparent; }
.md-btn-toggle { display: none; }
.md-btn-danger { color: var(--vp-c-danger-1); border-color: var(--vp-c-danger-1); }
.md-btn-danger:hover:not(:disabled) { color: var(--vp-c-danger-1); border-color: var(--vp-c-danger-1); background: var(--vp-c-danger-soft); }
.markdown-workspace :is(button, textarea, input):focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.markdown-workspace .md-history-search input:focus-visible { outline: none; }
.md-confirmation, .md-error { padding: 12px; border: 1px solid var(--vp-c-danger-1); border-radius: 8px; background: var(--vp-c-danger-soft); color: var(--vp-c-text-1); font-size: 13px; line-height: 1.7; overflow-wrap: anywhere; }
.md-confirmation { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.md-confirmation p { flex: 1 1 200px; }
.md-confirmation-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.md-error strong { color: var(--vp-c-danger-1); font-weight: 650; }
/* Keep success feedback and the normal hint in the same reserved row. Clearing
   feedback on a file switch must not shrink the page or clamp its scrollY. */
.md-workspace-feedback { display: grid; min-width: 0; min-height: 32px; align-items: start; }
.md-workspace-feedback > p { grid-area: 1 / 1; min-width: 0; margin: 0; }
.md-workspace-hint.is-obscured { visibility: hidden; }
.md-message { padding: 6px 10px; border-radius: 8px; color: var(--vp-c-brand-1); font-size: 13px; line-height: 20px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.md-message.has-message { background: var(--vp-c-brand-soft); }
.md-loading, .md-workspace-hint { font-size: 13px; color: var(--vp-c-text-2); line-height: 1.7; }
.md-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.toolbox-markdown-preview :deep(.tool-markdown-content) { font-size: 14px; line-height: 1.75; overflow-wrap: anywhere; }
.toolbox-markdown-preview :deep(.tool-markdown-content > :first-child) { margin-top: 0; }
.toolbox-markdown-preview :deep(p), .toolbox-markdown-preview :deep(blockquote), .toolbox-markdown-preview :deep(ul), .toolbox-markdown-preview :deep(ol), .toolbox-markdown-preview :deep(pre) { margin: 10px 0; }
.toolbox-markdown-preview :deep(.tool-md-heading) { line-height: 1.4; margin: 20px 0 10px; font-weight: 650; font-size: 16px; }
.toolbox-markdown-preview :deep([data-depth="1"]) { font-size: 24px; }
.toolbox-markdown-preview :deep([data-depth="2"]) { font-size: 20px; }
.toolbox-markdown-preview :deep(ul), .toolbox-markdown-preview :deep(ol) { padding-left: 24px; }
.toolbox-markdown-preview :deep(ul) { list-style: disc; }
.toolbox-markdown-preview :deep(ol) { list-style: decimal; }
.toolbox-markdown-preview :deep(blockquote) { padding: 4px 12px; border-left: 3px solid var(--vp-c-brand-1); color: var(--vp-c-text-2); }
.toolbox-markdown-preview :deep(hr) { margin: 18px 0; border: 0; border-top: 1px solid var(--tool-border); }
.toolbox-markdown-preview :deep(pre) { padding: 12px; background: var(--tool-surface); border: 1px solid var(--tool-border); border-radius: 6px; overflow: auto; white-space: pre; }
.toolbox-markdown-preview :deep(code) { font-family: var(--vp-font-family-mono); font-size: 12px; }
.toolbox-markdown-preview :deep(:not(pre) > code) { background: var(--vp-c-brand-soft); color: var(--vp-c-brand-1); padding: 2px 5px; border-radius: 3px; }
.toolbox-markdown-preview :deep(.tool-md-link) { color: var(--vp-c-brand-1); text-decoration: underline dotted; }
.toolbox-markdown-preview :deep(.tool-md-image) { color: var(--vp-c-text-2); font-style: italic; }
.toolbox-markdown-preview :deep(.tool-md-table) { max-width: 100%; overflow-x: auto; }
.toolbox-markdown-preview :deep(table) { border-collapse: collapse; width: 100%; margin: 10px 0; }
.toolbox-markdown-preview :deep(td), .toolbox-markdown-preview :deep(th) { padding: 7px 10px; border: 1px solid var(--tool-border); text-align: left; }
.toolbox-markdown-preview :deep(th) { background: var(--tool-surface); font-weight: 600; }

/* Let the edit and preview panes occupy the extra vertical space while keeping
   the same editor instance, filename, history and save controls. */
.markdown-workspace.is-fullscreen { flex: 1 1 auto; min-height: 0; align-items: stretch; }
.markdown-workspace.is-fullscreen .md-workspace-main { display: flex; flex-direction: column; min-height: 0; }
.markdown-workspace.is-fullscreen .md-editor-grid { flex: 1 1 auto; min-height: 280px; align-items: stretch; }
.markdown-workspace.is-fullscreen .md-editor-field { display: flex; flex-direction: column; min-height: 0; }
.markdown-workspace.is-fullscreen :is(.markdown-editor, .toolbox-markdown-preview) { flex: 1 1 auto; min-height: 240px; height: auto; }
.markdown-workspace.is-fullscreen .markdown-editor { resize: none; }
@media (min-width: 1024px) {
  .markdown-workspace.is-fullscreen .md-history { display: flex; flex-direction: column; min-height: 0; }
  .markdown-workspace.is-fullscreen .md-history-content { display: flex; flex: 1; flex-direction: column; min-height: 0; }
  .markdown-workspace.is-fullscreen .md-history-list { flex: 1 1 auto; max-height: none; align-content: start; min-height: 0; }
}

@media (max-width: 1023px) {
  .markdown-workspace { grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .markdown-workspace.is-fullscreen { grid-template-rows: auto minmax(0, 1fr); }
  .md-btn-toggle { display: inline-flex; }
  .md-history-content:not(.is-expanded) { display: none; }
  .md-history-list { max-height: 240px; }
}
@media (max-width: 640px) {
  .md-editor-grid { grid-template-columns: minmax(0, 1fr); }
  .md-file-toolbar { grid-template-columns: minmax(0, 1fr); grid-template-areas: "label" "name" "status" "preview"; gap: 8px; }
  .md-save-status { justify-self: start; max-width: 100%; }
  .markdown-editor, .toolbox-markdown-preview { min-height: 315px; height: 315px; }
  .markdown-workspace.is-fullscreen .md-editor-grid { flex: none; }
  .markdown-workspace.is-fullscreen :is(.markdown-editor, .toolbox-markdown-preview) { flex: none; min-height: 315px; height: clamp(315px, 48dvh, 500px); }
  .md-file-toolbar > input, .markdown-editor, .md-history-search input { font-size: 16px; }
  .md-btn-new, .md-delete { min-width: var(--ms-form-height, 44px); }
  .md-spacer { display: none; }
}
@media (pointer: coarse) {
  .md-btn-new, .md-delete { min-width: var(--ms-form-height, 44px); }
}
@media (prefers-reduced-motion: reduce) {
  .md-history-item, .md-btn { transition: none; }
}
</style>
