/**
 * 正则匹配模型：限制输入和结果数量，处理空匹配及 Unicode 字符的游标推进。
 * 实际运行由 Worker 隔离；高亮返回文本片段，由 Vue 转义渲染而不是插入用户 HTML。
 */
export const MAX_REGEX_PATTERN = 500;
export const MAX_REGEX_TEXT = 20_000;
export const MAX_REGEX_RESULTS = 200;

/** Execute only inside the isolated, time-limited worker in browser UI. */
export function matchRegex(pattern, flags, text) {
  if (pattern.length > MAX_REGEX_PATTERN || text.length > MAX_REGEX_TEXT) throw new Error('正则表达式或待匹配文本太长。');
  const regex = new RegExp(pattern, flags);
  const matches = [];
  let truncated = false;
  let result;
  while ((result = regex.exec(text)) !== null) {
    if (matches.length >= MAX_REGEX_RESULTS) { truncated = true; break; }
    // Keep displayed captures bounded even when a single match is very long.
    const clip = value => value === undefined ? null : value.length > 500 ? value.slice(0, 500) + '…' : value;
    matches.push({ text: clip(result[0]), index: result.index, length: result[0].length, groups: result.slice(1, 21).map(clip), captureCount: result.length - 1 });
    if (!regex.global) break;
    if (result[0].length === 0) {
      const codePoint = text.codePointAt(regex.lastIndex);
      regex.lastIndex += (regex.unicode || regex.unicodeSets) && codePoint > 0xffff ? 2 : 1;
    }
  }
  return { matches, truncated };
}

/** Split the original text into escaped Vue display segments using match offsets. */
export function highlightRegex(text, matches) {
  const parts = [];
  let cursor = 0;
  for (const match of matches) {
    const start = match.index;
    const end = start + match.length;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < cursor || end > text.length || end < start) continue;
    if (start > cursor) parts.push({ matched: false, empty: false, text: text.slice(cursor, start) });
    parts.push({ matched: true, empty: start === end, text: text.slice(start, end) });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ matched: false, empty: false, text: text.slice(cursor) });
  return parts;
}
