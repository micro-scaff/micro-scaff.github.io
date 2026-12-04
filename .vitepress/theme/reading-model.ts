/** Pure reading-state helpers shared by the browser composable and regression tests. */
import type { CatalogDocument } from "./document-catalog";

export type RecentRead = {
  url: string;
  title: string;
  section: string;
  progress: number;
  visitedAt: string;
  scrollY: number;
};

export type Bookmark = {
  url: string;
  title: string;
  section: string;
  savedAt: string;
};

export type ReadingPreferences = {
  fontSize: "small" | "normal" | "large";
  lineHeight: "compact" | "normal" | "loose";
};

export const RECENT_LIMIT = 40;
export const BOOKMARK_LIMIT = 200;
export const readingDefaults: ReadingPreferences = { fontSize: "normal", lineHeight: "normal" };
export const recordFields = ({ url, title, section }: CatalogDocument) => ({ url, title, section });
const toNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : 0;
export const clampProgress = (value: unknown) => Math.round(Math.min(100, Math.max(0, toNumber(value))));
export const clampScroll = (value: unknown) => Math.max(0, Math.round(toNumber(value)));
const validDate = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
type FindDocument = (url: string) => CatalogDocument | undefined;
const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

function readRecords<T>(value: unknown, find: FindDocument, readRecord: (item: Record<string, unknown>, doc: CatalogDocument) => T | null, limit: number): T[] {
  if (!Array.isArray(value)) return [];
  const result: T[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const item = asRecord(entry);
    // Storage records are site-relative, never external URLs.
    if (typeof item.url !== "string" || !item.url.startsWith("/") || item.url.startsWith("//")) continue;
    const doc = find(item.url);
    if (!doc || seen.has(doc.url)) continue;
    const record = readRecord(item, doc);
    if (record) {
      result.push(record);
      seen.add(doc.url);
      if (result.length >= limit) break;
    }
  }
  return result;
}

/** Update canonical titles/paths, discard missing/duplicate/invalid entries. */
export function sanitizeReadingState(value: unknown, find: FindDocument) {
  const stored = asRecord(value);
  const savedPreferences = asRecord(stored.preferences);
  const preferences: ReadingPreferences = {
    fontSize: savedPreferences.fontSize === "small" || savedPreferences.fontSize === "large" ? savedPreferences.fontSize : readingDefaults.fontSize,
    lineHeight: savedPreferences.lineHeight === "compact" || savedPreferences.lineHeight === "loose" ? savedPreferences.lineHeight : readingDefaults.lineHeight,
  };
  const recent = readRecords<RecentRead>(stored.recent, find, (item, doc) => {
    if (!validDate(item.visitedAt)) return null;
    return { ...recordFields(doc), visitedAt: item.visitedAt, progress: clampProgress(item.progress), scrollY: clampScroll(item.scrollY) };
  }, RECENT_LIMIT);
  const bookmarks = readRecords<Bookmark>(stored.bookmarks, find, (item, doc) => {
    if (!validDate(item.savedAt)) return null;
    return { ...recordFields(doc), savedAt: item.savedAt };
  }, BOOKMARK_LIMIT);
  return { preferences, recent, bookmarks };
}

/** Compute progress for the body only (excluding related content/footer and fixed header). */
export function calculateReadingProgress(articleTop: number, articleHeight: number, headerHeight: number, viewportHeight: number) {
  const visibleHeight = Math.max(1, viewportHeight - headerHeight);
  const distance = Math.max(0, articleHeight - visibleHeight);
  return distance <= 0
    ? articleHeight <= 0 ? 100 : clampProgress((viewportHeight - articleTop) / articleHeight * 100)
    : clampProgress((headerHeight - articleTop) / distance * 100);
}

/** An explicit continue-reading link carries a one-time query marker. */
export function createResumeUrl(url: string) {
  return url + "?resume=1";
}

export function consumeResumeUrl(href: string) {
  const url = new URL(href);
  const marked = url.searchParams.get("resume") === "1";
  if (marked) url.searchParams.delete("resume");
  // A specific chapter anchor takes precedence if manually combined.
  return { marked, shouldResume: marked && !url.hash, href: url.href };
}

export function restoreReadingPosition(savedScrollY: number, articleBottom: number, viewportHeight: number) {
  return Math.min(clampScroll(savedScrollY), Math.max(0, articleBottom - viewportHeight));
}
