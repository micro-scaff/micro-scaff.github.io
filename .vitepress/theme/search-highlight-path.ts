/** VitePress canonicalizes encoded paths and index/HTML/Markdown URLs after navigation. */
export function normalizeSearchPath(pathname: string): string {
  let value = pathname;
  try { value = decodeURIComponent(value); } catch { /* Preserve malformed encodings. */ }
  return value.replace(/\.(?:html|md)$/i, '').replace(/(?:^|\/)index$/i, '').replace(/\/+$/, '') || '/';
}
