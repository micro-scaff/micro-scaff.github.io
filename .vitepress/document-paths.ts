/** Canonical comparison key for documentation paths, not a navigation URL. */
export function normalizeDocumentUrl(pathname: string, base = '/'): string {
  const encodeSegment = (segment: string) => {
    try { segment = decodeURIComponent(segment); } catch { /* tolerate a literal % */ }
    return encodeURIComponent(segment).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase());
  };
  const encodePath = (value: string) => ('/' + value.replace(/^\/+/, '')).split('/').map(encodeSegment).join('/');
  let raw = pathname.trim();
  if (/^https?:\/\//i.test(raw)) {
    try { raw = new URL(raw).pathname; } catch { /* malformed URL: compare as path */ }
  }
  let key = encodePath(raw.split(/[?#]/, 1)[0]);
  const basePath = encodePath(base).replace(/\/+$/, '');
  if (basePath && basePath !== '/.') {
    if (key === basePath) key = '/';
    else if (key.startsWith(basePath + '/')) key = key.slice(basePath.length);
  }
  return key.replace(/\/(?:index)(?:\.html|\.md)?\/?$/i, '/')
    .replace(/\.(?:html|md)$/i, '').replace(/\/+$/, '') || '/';
}
