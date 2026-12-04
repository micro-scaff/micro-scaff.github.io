import catalog from '../generated/documents.json';
import { normalizeDocumentUrl } from '../document-paths';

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
