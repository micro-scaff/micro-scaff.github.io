/**
 * 限制正则匹配的输入和结果规模，处理空匹配及 Unicode 游标推进。
 * 匹配放在独立线程执行，高亮仅返回由 Vue 转义渲染的文本片段。
 */
const MAX_REGEX_PATTERN = 500;

const MAX_REGEX_TEXT = 20_000;

const MAX_REGEX_RESULTS = 200;

interface IRegexMatch {
  text: string;
  index: number;
  length: number;
  groups: (string | null)[];
  captureCount: number;
}

interface IRegexResult {
  matches: IRegexMatch[];
  truncated: boolean;
}

interface IRegexPart {
  matched: boolean;
  empty: boolean;
  text: string;
}

/**
 * 截短用于展示的长文本，保留完整匹配的索引与长度供原文高亮。
 * @param value 匹配内容或捕获组文本。
 * @returns 最多 500 个 UTF-16 代码单元及可选省略号。
 */
function clip(value: string): string {
  if (value.length <= 500) {
    return value;
  }

  // 第 500 个代码单元若是代理对的开头，整体舍去该码点，避免展示孤立的高代理字符。
  const end = (value.codePointAt(499) ?? 0) > 0xFF_FF ? 499 : 500;

  return `${value.slice(0, end)}…`;
}

/**
 * 在可超时终止的独立线程中执行正则匹配，未参与匹配的捕获组记为 null。
 * @param pattern 正则表达式源码。
 * @param flags 正则标志位。
 * @param text 待匹配的原文。
 * @returns 匹配列表及是否因超过结果上限而截断。
 */
function matchRegex(pattern: string, flags: string, text: string): IRegexResult {
  if (pattern.length > MAX_REGEX_PATTERN || text.length > MAX_REGEX_TEXT) {
    throw new Error("正则表达式或待匹配文本太长。");
  }

  const regex = new RegExp(pattern, flags);

  const matches: IRegexMatch[] = [];

  let truncated = false;

  let result: RegExpExecArray | null;

  while ((result = regex.exec(text)) !== null) {
    if (matches.length >= MAX_REGEX_RESULTS) {
      truncated = true;

      break;
    }

    matches.push({
      text: clip(result[0]),
      index: result.index,
      length: result[0].length,
      groups: result.slice(1, 21).map(value => {
        return (value === undefined ? null : clip(value));
      }),
      captureCount: result.length - 1
    });

    if (!regex.global) {
      break;
    }

    if (result[0].length === 0) {

      // Unicode 模式下空匹配需要跨过完整码点，末尾也要推进以结束循环。
      const codePoint = text.codePointAt(regex.lastIndex) ?? 0;

      regex.lastIndex += (regex.unicode || regex.unicodeSets) && codePoint > 0xFF_FF ? 2 : 1;
    }
  }

  return {
    matches,
    truncated
  };
}

/**
 * 按下标分割原文，忽略越界或重叠的匹配范围。
 * @param text 匹配时使用的原文。
 * @param matches 按出现顺序排列的匹配位置。
 * @returns 原文片段和各自的匹配、空匹配标记。
 */
function highlightRegex(text: string, matches: readonly Pick<IRegexMatch, "index" | "length">[]): IRegexPart[] {
  const parts: IRegexPart[] = [];

  let cursor = 0;

  for (const match of matches) {
    const start = match.index;

    const end = start + match.length;

    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < cursor || end > text.length || end < start) {
      continue;
    }

    if (start > cursor) {
      parts.push({
        matched: false,
        empty: false,
        text: text.slice(cursor, start)
      });
    }

    parts.push({
      matched: true,
      empty: start === end,
      text: text.slice(start, end)
    });
    cursor = end;
  }

  if (cursor < text.length) {
    parts.push({
      matched: false,
      empty: false,
      text: text.slice(cursor)
    });
  }

  return parts;
}

export type {
  IRegexMatch, IRegexPart, IRegexResult
};
export {
  MAX_REGEX_PATTERN, MAX_REGEX_TEXT, MAX_REGEX_RESULTS, matchRegex, highlightRegex
};
