/**
 * 文档目录适配层：使用构建生成的目录提供查找、推荐和展示数据。
 * 目录是页面导航与阅读状态的共同依据，功能页不应作为普通文章加入列表。
 */
import catalog from "../generated/documents.json";
import * as documentPaths from "../document-paths";
import {
  isVisibleDocument
} from "../document-visibility";

interface ICatalogDocument {
  relative: string;
  title: string;
  url: string;
  section: string;

  /** 仅项目实践的已登记项目提供显示名称，旧目录和普通文章可省略。 */
  projectName?: string;
  updated: string | null;
  readingMinutes?: number;
  relatedUrls?: string[];
}

const {
  documents
} = catalog;

const visibleDocuments = documents.filter(isVisibleDocument);

const visibleDocumentUrls = new Set(visibleDocuments.map(doc => {
  return doc.url;
}));

const byPath = new Map(documents.map(doc => {
  return [
    documentPaths.normalizeDocumentUrl(doc.url),
    doc
  ];
}));

/**
 * 用规范路径在构建目录中查找文章，不把功能页面视为文章。
 * @param pathname 原始文档路径或 URL。
 * @param base 部署时的站点前缀，默认为根目录。
 * @returns 命中的目录记录，未收录时返回 undefined。
 */
function findDocument(pathname: string, base = "/"): ICatalogDocument | undefined {
  return byPath.get(documentPaths.normalizeDocumentUrl(pathname, base));
}

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

/**
 * 将不同格式的时间统一转换为上海时区日期。
 * @param value 日期字符串、毫秒值、日期对象或缺失值。
 * @returns 年、月、日以短横线连接的日期，无效输入显示暂无记录。
 */
function formatDocumentDate(value: string | number | Date | null | undefined): string {
  if (value === undefined || value === null) {
    return "暂无日期记录";
  }

  // 空字符串会得到无效日期，沿用下方的占位文案。
  const date = value instanceof Date ? value : new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "暂无日期记录";
  }

  const parts = dateFormatter.formatToParts(date);

  /**
   * 提取本地化日期片段，避免依赖浏览器的日期分隔符。
   * @param type 需要提取的年、月或日。
   * @returns 对应的日期片段，未找到时返回空字符串。
   */
  const get = (type: Intl.DateTimeFormatPartTypes): string => {
    return parts.find(part => {
      return part.type === type;
    })?.value ?? "";
  };

  return `${get("year")}-${get("month")}-${get("day")}`;
}

export type { ICatalogDocument as CatalogDocument };

export {
  documents, visibleDocuments, visibleDocumentUrls, findDocument, formatDocumentDate
};

export { normalizeDocumentUrl } from "../document-paths";
