/**
 * 文档目录适配层：使用构建生成的目录提供查找、推荐和展示数据。
 * 目录是页面导航与阅读状态的共同依据，功能页不应作为普通文章加入列表。
 */
import catalog from '../generated/documents.json';
import { normalizeDocumentUrl } from '../document-paths';
import { isVisibleDocument } from '../document-visibility';

export { normalizeDocumentUrl };

export interface CatalogDocument {
  relative: string;
  title: string;
  url: string;
  section: string;
  updated: string | null;
  readingMinutes?: number;
  relatedUrls?: string[];
}

export const documents: readonly CatalogDocument[] = catalog.documents;
export const visibleDocuments = documents.filter(isVisibleDocument);
export const visibleDocumentUrls = new Set(visibleDocuments.map(doc => doc.url));
const byPath = new Map(documents.map(doc => [normalizeDocumentUrl(doc.url), doc]));

/** Finds only real catalog documents, never standalone utilities or generated layout pages. */
export function findDocument(pathname: string, base = '/'): CatalogDocument | undefined {
  return byPath.get(normalizeDocumentUrl(pathname, base));
}

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
});

export function formatDocumentDate(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return '暂无日期记录';
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '暂无日期记录';
  const parts = dateFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}
