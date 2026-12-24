/**
 * 计算差异视图的可见行与预渲染缓冲，合并展示时保留两侧原始行号。
 * 上占位、渲染行与下占位的高度总和等于完整内容高度。
 */
import type {
  IDiffLine,
  IDiffRow
} from "./diff.ts";

// 行高与组件 CSS 的 --diff-row-height 同步。
const DIFF_ROW_HEIGHT = 28;

const OVERSCAN_ROWS = 16;

const LINE_SEPARATOR = /[\n\r\v\f\u{85}\u{2028}\u{2029}]/gu;

interface IDiffWindow {
  start: number;
  end: number;
  before: number;
  after: number;
}

interface IUnifiedRow {
  kind: "equal" | "add" | "remove";
  leftNumber?: number;
  rightNumber?: number;
  line: IDiffLine;
}

/**
 * 在可见行上下保留缓冲，限制窗口不超出结果范围。
 * @param length 全部结果行数。
 * @param scrollTop 纵向滚动距离，单位为像素。
 * @param viewportHeight 扣除表头后的可见高度，单位为像素。
 * @returns 左闭右开的渲染行范围及上下占位高度。
 */
function getDiffWindow(length: number, scrollTop: number, viewportHeight: number): IDiffWindow {
  const total = Math.max(0, Math.floor(length));

  const height = Math.max(DIFF_ROW_HEIGHT, viewportHeight);

  const offset = Math.max(0, Math.min(scrollTop, total * DIFF_ROW_HEIGHT - height));

  const first = Math.min(total, Math.floor(offset / DIFF_ROW_HEIGHT));

  const last = Math.min(total, Math.ceil((offset + height) / DIFF_ROW_HEIGHT));

  const start = Math.max(0, first - OVERSCAN_ROWS);

  const end = Math.min(total, last + OVERSCAN_ROWS);

  return {
    start,
    end,
    before: start * DIFF_ROW_HEIGHT,
    after: (total - end) * DIFF_ROW_HEIGHT
  };
}

/**
 * 将强制换行符显示为 Unicode 转义，避免虚拟滚动中一行占用多行高度。
 * @param text 当前行的原文。
 * @returns 可在单行显示的文本。
 */
function formatDiffLine(text: string): string {
  return text.replaceAll(LINE_SEPARATOR, char => {
    const codePoint = char.codePointAt(0) ?? 0;

    return `\\u${codePoint.toString(16).padStart(4, "0")}`;
  });
}

/**
 * 按等宽字体估算每行所占列数，确保纵向滚动时横向滚动条不抖动。
 * @param text 当前行的原文。
 * @returns 预计显示列数，制表符和非 ASCII 字符占两列。
 */
function getDiffLineColumns(text: string): number {
  let columns = 0;

  for (const char of formatDiffLine(text)) {
    if (char === "\t") {
      columns += 2;
    } else {
      columns += (char.codePointAt(0) ?? 0) <= 0x7F ? 1 : 2;
    }
  }

  return columns;
}

/**
 * 把修改行拆成先删除后新增的两行，便于单栏阅读。
 * @param rows 双栏视图的行列表。
 * @returns 保留左右原始行号的单栏结果。
 */
function getUnifiedRows(rows: readonly IDiffRow[]): IUnifiedRow[] {
  const unified: IUnifiedRow[] = [];

  for (const row of rows) {
    if (row.kind === "equal") {
      const line = row.left ?? row.right;

      if (line) {
        unified.push({
          kind: "equal",
          leftNumber: row.left?.number,
          rightNumber: row.right?.number,
          line
        });
      }
    } else {
      if (row.left) {
        unified.push({
          kind: "remove",
          leftNumber: row.left.number,
          line: row.left
        });
      }

      if (row.right) {
        unified.push({
          kind: "add",
          rightNumber: row.right.number,
          line: row.right
        });
      }
    }
  }

  return unified;
}

export type {
  IDiffWindow, IUnifiedRow
};
export {
  DIFF_ROW_HEIGHT, getDiffWindow, formatDiffLine, getDiffLineColumns, getUnifiedRows
};
