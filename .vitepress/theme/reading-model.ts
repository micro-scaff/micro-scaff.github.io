/** 阅读状态的纯函数。校验缓存记录、计算阅读进度并处理单次续读请求。 */
import type {
  CatalogDocument
} from "./document-catalog";

interface IRecentRead {
  url: string;
  title: string;
  section: string;
  progress: number;
  visitedAt: string;
  scrollY: number;
}

interface IBookmark {
  url: string;
  title: string;
  section: string;
  savedAt: string;
}

interface IReadingPreferences {
  fontSize: "small" | "normal" | "large";
  lineHeight: "compact" | "normal" | "loose";
}

const RECENT_LIMIT = 40;

const BOOKMARK_LIMIT = 200;

const readingDefaults: IReadingPreferences = {
  fontSize: "normal",
  lineHeight: "normal"
};

/**
 * 只从当前目录提取持久化所需的公共字段，避免缓存失效的元数据。
 * @param doc 查找到的有效文章。
 * @returns 用于阅读历史和收藏的路径、标题及分类。
 */
const recordFields = (doc: CatalogDocument): Pick<CatalogDocument, "url" | "title" | "section"> => {
  const {
    url, title, section
  } = doc;

  return {
    url,
    title,
    section
  };
};

/**
 * 从可能损坏的存储值中读取有效数字。
 * @param value 未知类型的存储值。
 * @returns 有效数字，非数字或无限值回退到零。
 */
const toNumber = (value: unknown): number => {
  return (typeof value === "number" && Number.isFinite(value) ? value : 0);
};

/**
 * 校验并取整阅读进度，防止进度条越界。
 * @param value 原始阅读百分比。
 * @returns 零到一百之间的整数百分比。
 */
const clampProgress = (value: unknown): number => {
  const numeric = toNumber(value);

  return Math.round(Math.min(100, Math.max(0, numeric)));
};

/**
 * 校验滚动位置并排除负值。
 * @param value 保存的纵向滚动坐标。
 * @returns 非负整数，单位为像素。
 */
const clampScroll = (value: unknown): number => {
  return Math.max(0, Math.round(toNumber(value)));
};

/**
 * 检查时间字段是否为可解析的字符串，拒绝无效缓存。
 * @param value 访问或收藏时间。
 * @returns 输入可解析为日期字符串时返回真。
 */
const validDate = (value: unknown): value is string => {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
};

type TFindDocument = (url: string) => CatalogDocument | undefined;

/**
 * 将不可信的缓存内容收窄为可读取字段的普通对象。
 * @param value 从存储反序列化得到的值。
 * @returns 原始记录，非对象或数组返回空对象。
 */
const asRecord = (value: unknown): Record<string, unknown> => {
  return (value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
};

/**
 * 按保存顺序过滤失效和重复记录，只保留当前目录中的文章。
 * @param value 缓存中的原始集合。
 * @param find 按地址查找当前目录项的方法。
 * @param readRecord 将合法记录和最新目录合并的方法，无效时返回 null。
 * @param limit 允许保留的最多记录数。
 * @returns 通过校验且未超过容量限制的记录列表。
 */
function readRecords<T>(value: unknown, find: TFindDocument, readRecord: (item: Record<string, unknown>, doc: CatalogDocument) => T | null, limit: number): T[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const result: T[] = [];

  const seen = new Set<string>();

  for (const entry of value) {
    const item = asRecord(entry);

    // 本地记录必须是站内绝对路径，忽略外站地址和协议相对地址。
    if (typeof item.url !== "string" || !item.url.startsWith("/") || item.url.startsWith("//")) {
      continue;
    }

    const doc = find(item.url);

    if (!doc || seen.has(doc.url)) {
      continue;
    }

    const record = readRecord(item, doc);

    if (record) {
      result.push(record);
      seen.add(doc.url);

      if (result.length >= limit) {
        break;
      }
    }
  }

  return result;
}

/**
 * 重建阅读记录和收藏，校验偏好并刷新标题和路径。
 * @param value 未校验的本地缓存内容。
 * @param find 按站内地址查找有效文档的方法。
 * @returns 可直接应用到当前会话的偏好、历史和收藏。
 */
function sanitizeReadingState(value: unknown, find: TFindDocument): {
  preferences: IReadingPreferences;
  recent: IRecentRead[];
  bookmarks: IBookmark[];
} {
  const stored = asRecord(value);

  const savedPreferences = asRecord(stored.preferences);

  const preferences = {
    ...readingDefaults
  };

  if (savedPreferences.fontSize === "small" || savedPreferences.fontSize === "large") {
    preferences.fontSize = savedPreferences.fontSize;
  }

  if (savedPreferences.lineHeight === "compact" || savedPreferences.lineHeight === "loose") {
    preferences.lineHeight = savedPreferences.lineHeight;
  }

  const recent = readRecords<IRecentRead>(stored.recent, find, (item, doc) => {
    if (!validDate(item.visitedAt)) {
      return null;
    }

    return {
      ...recordFields(doc),
      visitedAt: item.visitedAt,
      progress: clampProgress(item.progress),
      scrollY: clampScroll(item.scrollY)
    };
  }, RECENT_LIMIT);

  const bookmarks = readRecords<IBookmark>(stored.bookmarks, find, (item, doc) => {
    if (!validDate(item.savedAt)) {
      return null;
    }

    return {
      ...recordFields(doc),
      savedAt: item.savedAt
    };
  }, BOOKMARK_LIMIT);

  return {
    preferences,
    recent,
    bookmarks
  };
}

/**
 * 仅按正文与可见视口计算进度，排除固定导航和页脚。
 * @param articleTop 正文顶部相对视口的位置，单位为像素。
 * @param articleHeight 正文完整高度，单位为像素。
 * @param headerHeight 顶部固定导航实际占用的高度，单位为像素。
 * @param viewportHeight 当前视口总高度，单位为像素。
 * @returns 零到一百之间的整数百分比，短文章按可见比例计算。
 */
function calculateReadingProgress(articleTop: number, articleHeight: number, headerHeight: number, viewportHeight: number): number {
  const visibleHeight = Math.max(1, viewportHeight - headerHeight);

  const distance = Math.max(0, articleHeight - visibleHeight);

  return distance <= 0
    ? (articleHeight <= 0 ? 100 : clampProgress((viewportHeight - articleTop) / articleHeight * 100))
    : clampProgress((headerHeight - articleTop) / distance * 100);
}

/**
 * 为明确点击续读的入口添加一次性标记。
 * @param url 目录中不含查询参数和锚点的规范地址。
 * @returns 带续读参数的站内地址。
 */
function createResumeUrl(url: string): string {
  return `${url}?resume=1`;
}

/**
 * 读取并移除一次性续读标记，保留原有查询和章节定位。
 * @param href 浏览器当前完整地址。
 * @returns 是否携带标记、是否恢复滚动和去除标记后的完整地址。
 */
function consumeResumeUrl(href: string): {
  marked: boolean;
  shouldResume: boolean;
  href: string;
} {
  const url = new URL(href);

  const marked = url.searchParams.get("resume") === "1";

  if (marked) {
    url.searchParams.delete("resume");
  }

  // 地址包含章节锚点时优先进入章节，避免续读位置覆盖显式跳转。
  return {
    marked,
    shouldResume: marked && !url.hash,
    href: url.href
  };
}

/**
 * 将曾经保存的位置限制在当前正文内，防止内容变短后滚到页脚。
 * @param savedScrollY 保存的纵向滚动坐标，单位为像素。
 * @param articleBottom 正文底部相对文档的绝对位置，单位为像素。
 * @param viewportHeight 当前视口高度，单位为像素。
 * @returns 允许恢复的纵向滚动位置，单位为像素。
 */
function restoreReadingPosition(savedScrollY: number, articleBottom: number, viewportHeight: number): number {
  return Math.min(clampScroll(savedScrollY), Math.max(0, articleBottom - viewportHeight));
}

export type {
  IRecentRead as RecentRead, IBookmark as Bookmark, IReadingPreferences as ReadingPreferences
};

export {
  RECENT_LIMIT, BOOKMARK_LIMIT, readingDefaults, recordFields, clampProgress, clampScroll, sanitizeReadingState, calculateReadingProgress, createResumeUrl, consumeResumeUrl, restoreReadingPosition
};
