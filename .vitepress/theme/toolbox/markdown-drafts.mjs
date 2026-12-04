/**
 * 草稿存储模型：集中处理文件名规范化、容量限制、数据校验与本地持久化。
 * 组件通过这些纯函数修改记录；读入的历史数据仍需校验，不能假定 localStorage 内容有效。
 */
import { MAX_MARKDOWN_LENGTH } from './utilities.mjs';

export const DRAFT_STORAGE_KEY = 'micro-scaff:markdown-drafts:v1';
export const MAX_DRAFTS = 50;
export const MAX_DRAFT_NAME_LENGTH = 120;

export function emptyDraftState() {
  return { activeId: null, drafts: [] };
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validDate = value => {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return false;
  return new Date(value).toISOString() === value;
};
const sorted = drafts => [...drafts].sort((a, b) =>
  Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
);

function validateText(name, content) {
  if (typeof name !== 'string' || typeof content !== 'string') throw new Error('草稿文件名或正文无效。');
  if (name.length > MAX_DRAFT_NAME_LENGTH) throw new Error(`文件名不能超过 ${MAX_DRAFT_NAME_LENGTH} 个字符。`);
  if (content.length > MAX_MARKDOWN_LENGTH) throw new Error(`Markdown 正文不能超过 ${MAX_MARKDOWN_LENGTH.toLocaleString()} 个字符。`);
}

function validateDraft(draft) {
  if (!record(draft) || typeof draft.id !== 'string' || !draft.id.trim() ||
      !validDate(draft.createdAt) || !validDate(draft.updatedAt) ||
      Date.parse(draft.updatedAt) < Date.parse(draft.createdAt)) {
    throw new Error('本地 Markdown 草稿数据格式无效。');
  }
  validateText(draft.name, draft.content);
  return { id: draft.id, name: draft.name, content: draft.content, createdAt: draft.createdAt, updatedAt: draft.updatedAt };
}

function validateState(state) {
  if (!record(state) || !Array.isArray(state.drafts) ||
      (state.activeId !== null && typeof state.activeId !== 'string')) {
    throw new Error('本地 Markdown 草稿数据格式无效。');
  }
  if (state.drafts.length > MAX_DRAFTS) throw new Error(`最多可暂存 ${MAX_DRAFTS} 份 Markdown 文件。`);
  const drafts = state.drafts.map(validateDraft);
  const ids = new Set(drafts.map(draft => draft.id));
  if (ids.size !== drafts.length || (state.activeId !== null && !ids.has(state.activeId))) {
    throw new Error('本地 Markdown 草稿索引无效。');
  }
  return { activeId: state.activeId, drafts: sorted(drafts) };
}

/** Storage is injected so this module is usable in SSR and pure tests. */
export function loadDraftState(storage) {
  if (!storage || typeof storage.getItem !== 'function') throw new Error('当前浏览器无法读取本地暂存。');
  const raw = storage.getItem(DRAFT_STORAGE_KEY);
  if (raw === null) return emptyDraftState();
  let state;
  try {
    state = JSON.parse(raw);
  } catch {
    throw new Error('本地 Markdown 草稿无法读取，原数据未被覆盖。');
  }
  return validateState(state);
}

export function saveDraftState(storage, state) {
  if (!storage || typeof storage.setItem !== 'function') throw new Error('当前浏览器无法写入本地暂存。');
  const next = validateState(state);
  // Protect the previous payload if it could not be restored. Storage access,
  // quota failures and malformed data are propagated, never silently erased.
  loadDraftState(storage);
  storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
  return next;
}

let sequence = 0;
function createId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `md-${Date.now().toString(36)}-${(++sequence).toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function createDraft({ name = '', content = '' } = {}, now = new Date()) {
  validateText(name, content);
  const timestamp = new Date(now).toISOString();
  return { id: createId(), name, content, createdAt: timestamp, updatedAt: timestamp };
}

/** A previous file is updated by its ID, even when its filename changes. */
export function upsertDraft(state, draft, now = new Date()) {
  const current = validateState(state);
  const valid = validateDraft(draft);
  const previous = current.drafts.find(item => item.id === valid.id);
  if (!previous && current.drafts.length >= MAX_DRAFTS) {
    throw new Error(`最多可暂存 ${MAX_DRAFTS} 份 Markdown 文件，请先导出或删除不再需要的文件。`);
  }
  const timestamp = new Date(now).toISOString();
  const modified = !previous || previous.name !== valid.name || previous.content !== valid.content;
  const updated = {
    ...valid,
    createdAt: previous?.createdAt ?? valid.createdAt,
    // Keep chronological order valid even if the device clock moves backwards.
    updatedAt: modified
      ? new Date(Math.max(Date.parse(timestamp), Date.parse(previous?.updatedAt ?? valid.updatedAt))).toISOString()
      : previous.updatedAt
  };
  return {
    activeId: updated.id,
    drafts: sorted([...current.drafts.filter(item => item.id !== updated.id), updated])
  };
}

export function removeDraft(state, id) {
  const current = validateState(state);
  const drafts = current.drafts.filter(item => item.id !== id);
  return {
    activeId: drafts.some(item => item.id === current.activeId) ? current.activeId : drafts[0]?.id ?? null,
    drafts
  };
}

function firstHeading(content) {
  let fence = null;
  let preceding = '';
  for (const line of content.split(/\r\n?|\n/)) {
    if (fence) {
      const close = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      continue;
    }
    const open = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (open) {
      fence = open[1];
      preceding = '';
      continue;
    }
    const heading = line.match(/^ {0,3}#[ \t]+(.+)$/);
    if (heading) {
      const title = heading[1].replace(/[ \t]+#+[ \t]*$/, '').trim();
      if (title) return title;
    }
    if (preceding && /^ {0,3}=+[ \t]*$/.test(line)) return preceding;
    preceding = /^ {0,3}[^\s#]/.test(line) ? line.trim() : '';
  }
  return '';
}

const reserved = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)(?:\.|$)/i;

/** Bound the filename by UTF-8 bytes without splitting a surrogate pair. */
function limitFilename(stem) {
  const encoder = new TextEncoder();
  let result = '';
  let bytes = 0;
  for (const char of stem) {
    const size = encoder.encode(char).length;
    if (result.length + char.length > MAX_DRAFT_NAME_LENGTH || bytes + size > 240) break;
    result += char;
    bytes += size;
  }
  return result;
}

function safeStem(value) {
  let stem = value.trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, '-')
    .replace(/(?:\.md)+$/i, '')
    .replace(/^[. ]+|[. ]+$/g, '');
  if (!stem || !/[^\s._-]/.test(stem)) return '';
  if (reserved.test(stem)) stem = '_' + stem;
  return limitFilename(stem).replace(/[. ]+$/g, '');
}

export function markdownFilename(name, content, now = new Date()) {
  let stem = safeStem(name) || safeStem(firstHeading(content));
  if (!stem) {
    const date = new Date(now);
    if (!Number.isFinite(date.getTime())) throw new Error('文件日期无效。');
    const pad = value => String(value).padStart(2, '0');
    stem = `临时记录-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }
  return stem + '.md';
}
