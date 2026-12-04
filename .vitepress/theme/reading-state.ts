/**
 * 阅读状态共享层：收藏、最近阅读与偏好在当前浏览器持久化。
 * 首次客户端读取时校验历史数据；存储受限时继续保留当前会话状态，服务端不访问 window。
 */
import { onMounted, ref } from "vue";
import { findDocument } from "./document-catalog";
import {
  clampProgress, clampScroll, recordFields, sanitizeReadingState, createResumeUrl,
  BOOKMARK_LIMIT, RECENT_LIMIT, readingDefaults,
  type RecentRead, type Bookmark, type ReadingPreferences,
} from "./reading-model";
export type { RecentRead, Bookmark, ReadingPreferences } from "./reading-model";

const STORAGE_KEY = "micro-scaff:reading:v1";
const recent = ref<RecentRead[]>([]);
const bookmarks = ref<Bookmark[]>([]);
const preferences = ref<ReadingPreferences>({ ...readingDefaults });
const hydrated = ref(false);

function persist() {
  if (!hydrated.value || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      recent: recent.value,
      bookmarks: bookmarks.value,
      preferences: preferences.value,
    }));
  } catch {
    // 隐私模式、存储空间不足等情况保持当前会话可用。
  }
}

function hydrate() {
  if (hydrated.value || typeof window === "undefined") return;
  try {
    const stored = sanitizeReadingState(JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}"), findDocument);
    recent.value = stored.recent;
    bookmarks.value = stored.bookmarks;
    preferences.value = stored.preferences;
  } catch {
    // 无法读取时不阻塞页面，使用默认状态。
  }
  hydrated.value = true;
  persist();
}

function getRecent(url: string) {
  const doc = findDocument(url);
  return doc && recent.value.find(record => record.url === doc.url);
}

/** 普通打开文章只更新访问时间，直到实际滚动才覆盖先前阅读位置。 */
function recordVisit(url: string) {
  const doc = findDocument(url);
  if (!doc) return;
  hydrate();
  const existing = getRecent(doc.url);
  recent.value = [{
    ...recordFields(doc),
    progress: existing?.progress ?? 0,
    scrollY: existing?.scrollY ?? 0,
    visitedAt: new Date().toISOString(),
  }, ...recent.value.filter(record => record.url !== doc.url)].slice(0, RECENT_LIMIT);
  persist();
}

function recordPosition(url: string, progress: number, scrollY: number) {
  const item = getRecent(url);
  // 比如用户已经清空历史，不因为旧滚动定时器重新加入记录。
  if (!item) return;
  const nextProgress = clampProgress(progress);
  const nextScroll = clampScroll(scrollY);
  if (item.progress === nextProgress && item.scrollY === nextScroll) return;
  item.progress = nextProgress;
  item.scrollY = nextScroll;
  persist();
}

function isBookmarked(url: string) {
  const doc = findDocument(url);
  return !!doc && bookmarks.value.some(record => record.url === doc.url);
}

function removeBookmark(url: string) {
  const doc = findDocument(url);
  if (!doc) return;
  bookmarks.value = bookmarks.value.filter(record => record.url !== doc.url);
  persist();
}

function toggleBookmark(url: string) {
  const doc = findDocument(url);
  if (!doc) return false;
  hydrate();
  if (isBookmarked(doc.url)) {
    removeBookmark(doc.url);
    return false;
  }
  bookmarks.value = [{ ...recordFields(doc), savedAt: new Date().toISOString() }, ...bookmarks.value].slice(0, BOOKMARK_LIMIT);
  persist();
  return true;
}

function clearHistory() {
  recent.value = [];
  persist();
}

/** 续读是显式动作，不改变普通文档链接的默认定位行为。 */
function resumeUrl(url: string) {
  const doc = findDocument(url);
  return doc ? createResumeUrl(doc.url) : url;
}

function setPreferences(next: ReadingPreferences) {
  preferences.value = { ...next };
  persist();
}

export function useReadingState() {
  // 初次 SSR 及 hydration 前使用空列表，等客户端 mounted 后再读存储。
  onMounted(hydrate);
  return {
    hydrated, recent, bookmarks, preferences, getRecent, recordVisit, recordPosition,
    isBookmarked, toggleBookmark, removeBookmark, clearHistory, resumeUrl, setPreferences,
  };
}
