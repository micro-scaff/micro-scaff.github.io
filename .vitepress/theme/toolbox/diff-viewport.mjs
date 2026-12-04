/**
 * 虚拟滚动模型：根据滚动距离和视口高度计算可见行，再增加预渲染缓冲。
 * 上占位 + 渲染行 + 下占位始终等于总高度；行高需与组件 CSS 同步。
 */
// Match the CSS row height via --diff-row-height. The sticky column header
// occupies the same space it would in normal flow, so scrollTop is also the
// body offset of the first row that isn't covered by the header.
export const DIFF_ROW_HEIGHT = 28;
const OVERSCAN_ROWS = 16;

export function getDiffWindow(length, scrollTop, viewportHeight) {
  const total = Math.max(0, Math.floor(length));
  const height = Math.max(DIFF_ROW_HEIGHT, viewportHeight);
  const offset = Math.max(0, Math.min(scrollTop, total * DIFF_ROW_HEIGHT - height));
  const first = Math.min(total, Math.floor(offset / DIFF_ROW_HEIGHT));
  const last = Math.min(total, Math.ceil((offset + height) / DIFF_ROW_HEIGHT));
  const start = Math.max(0, first - OVERSCAN_ROWS);
  const end = Math.min(total, last + OVERSCAN_ROWS);
  return { start, end, before: start * DIFF_ROW_HEIGHT, after: (total - end) * DIFF_ROW_HEIGHT };
}

const LINE_SEPARATOR = /[\n\r\u000b\u000c\u0085\u2028\u2029]/g;

// A JSON string or code line may contain a Unicode paragraph separator or
// another forced line break. Show its escape in the virtual row: preserving
// this distinction keeps text visible and prevents an extra visual row.
export function formatDiffLine(text) {
  return text.replace(LINE_SEPARATOR, char => '\\u' + char.codePointAt(0).toString(16).padStart(4, '0'));
}

// Width must be based on the complete result rather than the rendered window
// or horizontal scrollbars would change size as the user scrolls vertically.
// Account for tabs and wider non-ASCII fallback glyphs in a monospace editor.
export function getDiffLineColumns(text) {
  let columns = 0;
  for (const char of formatDiffLine(text)) {
    if (char === '\t') columns += 2;
    else columns += char.codePointAt(0) <= 0x7f ? 1 : 2;
  }
  return columns;
}

export function getUnifiedRows(rows) {
  const unified = [];
  for (const row of rows) {
    if (row.kind === 'equal') {
      const line = row.left ?? row.right;
      if (line) unified.push({ kind: 'equal', leftNumber: row.left?.number, rightNumber: row.right?.number, line });
    } else {
      if (row.left) unified.push({ kind: 'remove', leftNumber: row.left.number, line: row.left });
      if (row.right) unified.push({ kind: 'add', rightNumber: row.right.number, line: row.right });
    }
  }
  return unified;
}
