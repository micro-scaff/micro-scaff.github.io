/**
 * 阅读状态共享层：收藏、最近阅读与偏好在当前浏览器持久化。
 * 首次客户端读取时校验历史数据；存储受限时继续保留当前会话状态，服务端不访问 window。
 */
import {
  onMounted,
  ref
} from "vue";

import {
  findDocument
} from "./document-catalog";
import {
  clampProgress,
  clampScroll,
  recordFields,
  sanitizeReadingState,
  createResumeUrl,
  BOOKMARK_LIMIT,
  RECENT_LIMIT,
  readingDefaults
} from "./reading-model";
import type {
  RecentRead,
  Bookmark,
  ReadingPreferences
} from "./reading-model";

const STORAGE_KEY = "micro-scaff:reading:v1";

const recent = ref<RecentRead[]>([]);

const bookmarks = ref<Bookmark[]>([]);

const preferences = ref<ReadingPreferences>({
  ...readingDefaults
});

const hydrated = ref(false);

/**
 * 将完成初始化的阅读状态写入本地，存储不可用时保留会话数据。
 * @returns {void} 无返回值
 */
function persist(): void {
  if (!hydrated.value || typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      recent: recent.value,
      bookmarks: bookmarks.value,
      preferences: preferences.value
    }));
  } catch {

    // 隐私模式、存储空间不足等情况保持当前会话可用。
  }
}

/**
 * 仅在客户端首次挂载后读取本地记录，清理失效条目并恢复偏好。
 * @returns {void} 无返回值
 */
function hydrate(): void {
  if (hydrated.value || typeof window === "undefined") {
    return;
  }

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

/**
 * 通过规范地址查找当前文章的上次阅读记录。
 * @param url 站内文档地址。
 * @returns 现存记录，没有访问过或文章已移除时返回 undefined。
 */
function getRecent(url: string): RecentRead | undefined {
  const doc = findDocument(url);

  return doc && recent.value.find(record => {
    return record.url === doc.url;
  });
}

/**
 * 更新访问时间并将文章移至最近列表首位，实际滚动前保留旧位置。
 * @param url 已完成导航的文章地址。
 * @returns {void} 无返回值
 */
function recordVisit(url: string): void {
  const doc = findDocument(url);

  if (!doc) {
    return;
  }

  hydrate();
  const existing = getRecent(doc.url);

  recent.value = [
    {
      ...recordFields(doc),
      progress: existing?.progress ?? 0,
      scrollY: existing?.scrollY ?? 0,
      visitedAt: new Date().toISOString()
    },
    ...recent.value.filter(record => {
      return record.url !== doc.url;
    })
  ].slice(0, RECENT_LIMIT);
  persist();
}

/**
 * 更新已有文章的阅读位置，跳过已清空或没有变化的记录。
 * @param url 产生滚动事件时的文档地址。
 * @param progress 当前正文的已读百分比。
 * @param scrollY 纵向滚动位置，单位为像素。
 * @returns {void} 无返回值
 */
function recordPosition(url: string, progress: number, scrollY: number): void {
  const item = getRecent(url);

  // 比如用户已经清空历史，不因为旧滚动定时器重新加入记录。
  if (!item) {
    return;
  }

  const nextProgress = clampProgress(progress);

  const nextScroll = clampScroll(scrollY);

  if (item.progress === nextProgress && item.scrollY === nextScroll) {
    return;
  }

  item.progress = nextProgress;
  item.scrollY = nextScroll;
  persist();
}

/**
 * 判断有效目录项是否已收藏。
 * @param url 待检查的文章地址。
 * @returns 已收藏当前文档时返回真。
 */
function isBookmarked(url: string): boolean {
  const doc = findDocument(url);

  return !!doc && bookmarks.value.some(record => {
    return record.url === doc.url;
  });
}

/**
 * 按规范地址移除收藏，不改变阅读记录。
 * @param url 待取消收藏的文章地址。
 * @returns {void} 无返回值
 */
function removeBookmark(url: string): void {
  const doc = findDocument(url);

  if (!doc) {
    return;
  }

  bookmarks.value = bookmarks.value.filter(record => {
    return record.url !== doc.url;
  });
  persist();
}

/**
 * 切换收藏并按收藏时间限定列表长度。
 * @param url 当前文章地址。
 * @returns 操作后是否仍收藏，文档失效时返回假。
 */
function toggleBookmark(url: string): boolean {
  const doc = findDocument(url);

  if (!doc) {
    return false;
  }

  hydrate();

  if (isBookmarked(doc.url)) {
    removeBookmark(doc.url);

    return false;
  }

  bookmarks.value = [
    {
      ...recordFields(doc),
      savedAt: new Date().toISOString()
    },
    ...bookmarks.value
  ].slice(0, BOOKMARK_LIMIT);
  persist();

  return true;
}

/**
 * 只清空最近阅读列表并保留偏好和收藏。
 * @returns {void} 无返回值
 */
function clearHistory(): void {
  recent.value = [];
  persist();
}

/**
 * 仅为有效文档生成一次性续读链接。
 * @param url 读者选择继续阅读的文档地址。
 * @returns 携带续读标记的链接，未知文档保留原始地址。
 */
function resumeUrl(url: string): string {
  const doc = findDocument(url);

  return doc ? createResumeUrl(doc.url) : url;
}

/**
 * 替换并保存排版偏好，复制对象以隔离外部修改。
 * @param next 完整的字号和行距偏好。
 * @returns {void} 无返回值
 */
function setPreferences(next: ReadingPreferences): void {
  preferences.value = {
    ...next
  };
  persist();
}

const readingState = {
  hydrated,
  recent,
  bookmarks,
  preferences,
  getRecent,
  recordVisit,
  recordPosition,
  isBookmarked,
  toggleBookmark,
  removeBookmark,
  clearHistory,
  resumeUrl,
  setPreferences
};

/**
 * 为当前组件注册挂载时的初始化操作，复用浏览器会话状态。
 * @returns 响应式阅读数据和统一操作入口。
 */
export function useReadingState(): typeof readingState {

  // 初次 SSR 及 hydration 前使用空列表，等客户端 mounted 后再读存储。
  onMounted(hydrate);

  return {
    ...readingState
  };
}

export type * from "./reading-model";
