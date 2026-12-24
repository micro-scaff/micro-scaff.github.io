/**
 * 文本处理核心：分隔、去空白、删空项、大小写、去重、排序、拼接按固定顺序执行。
 * 去重保留首次出现位置；拼接前检查结果长度，避免自定义分隔符导致内存异常增长。
 */
import {
  MAX_TEXT_LENGTH
} from "../../utils/text.ts";

interface ITextRules {
  trim: boolean;
  removeEmpty: boolean;
  deduplicate: boolean;
  sort: "none" | "asc" | "desc";
  letterCase: "none" | "upper" | "lower";
  splitBy: string;
  joinBy: string;
}

interface ITextResult {
  value: string;
  inputItems: number;
  outputItems: number;
  removedEmpty: number;
  removedDuplicate: number;
}

interface ITextStats {
  characters: number;
  lines: number;
}

const MAX_TEXT_SEPARATOR_LENGTH = 32;

/**
 * 创建默认的逐行处理规则，默认保留空白和重复项。
 * @returns 独立的可编辑规则对象。
 */
const defaultTextRules = (): ITextRules => {
  return {
    trim: false,
    removeEmpty: false,
    deduplicate: false,
    sort: "none",
    letterCase: "none",
    splitBy: "\n",
    joinBy: "\n"
  };
};

const lineBreak = /\r\n|\r|\n/;

/**
 * 按 Unicode 码点统计字符，同时计入末尾空行。
 * @param text 待统计的原文或处理结果。
 * @returns 字符数和逻辑行数，空文本的行数为零。
 */
function countText(text: string): ITextStats {
  let characters = text.length;

  // 一个代理对占两个 UTF-16 单元，统计码点时只计一次。
  for (const character of text) {
    if (character.length === 2) {
      characters--;
    }
  }

  return {
    characters,
    lines: text.length > 0 ? text.split(lineBreak).length : 0
  };
}

/**
 * 检查分隔符是否非空且未超过长度限制。
 * @param separator 待检查的分隔符。
 * @param label 用于错误提示的字段名称。
 * @returns {void} 无返回值
 */
function validateSeparator(separator: string, label: string): void {
  if (typeof separator !== "string" || separator.length === 0) {
    throw new Error(`请输入${label}。`);
  }

  if (separator.length > MAX_TEXT_SEPARATOR_LENGTH) {
    throw new Error(`${label}最多支持 ${MAX_TEXT_SEPARATOR_LENGTH} 个字符。`);
  }
}

/**
 * 依次应用拆分、清理、大小写、去重、排序和拼接规则，保留原文。
 * @param text 原始输入文本。
 * @param options 需要覆盖的默认规则。
 * @returns 处理后的文本及输入、输出和删除项统计。
 */
function processText(text: string, options: Partial<ITextRules> = {}): ITextResult {
  if (typeof text !== "string") {
    throw new TypeError("输入内容必须是文本。");
  }

  if (text.length > MAX_TEXT_LENGTH) {
    throw new Error(`输入内容不能超过 ${MAX_TEXT_LENGTH.toLocaleString("zh-CN")} 个字符。`);
  }

  const rules = {
    ...defaultTextRules(),
    ...options
  };

  validateSeparator(rules.splitBy, "输入分隔符");
  validateSeparator(rules.joinBy, "输出分隔符");

  if (![
    "none",
    "asc",
    "desc"
  ].includes(rules.sort)) {
    throw new Error("请选择有效的排序方式。");
  }

  if (![
    "none",
    "upper",
    "lower"
  ].includes(rules.letterCase)) {
    throw new Error("请选择有效的大小写转换方式。");
  }

  let items = text === "" ? [] : text.split(rules.splitBy === "\n" ? lineBreak : rules.splitBy);

  const inputItems = items.length;

  let removedEmpty = 0;

  let removedDuplicate = 0;

  if (rules.trim) {
    items = items.map(item => {
      return item.trim();
    });
  }

  if (rules.removeEmpty) {
    const before = items.length;

    items = items.filter(item => {
      return item.trim().length > 0;
    });
    removedEmpty = before - items.length;
  }

  if (rules.letterCase === "upper") {
    items = items.map(item => {
      return item.toUpperCase();
    });
  } else if (rules.letterCase === "lower") {
    items = items.map(item => {
      return item.toLowerCase();
    });
  }

  if (rules.deduplicate) {
    const before = items.length;

    items = [
      ...new Set(items)
    ];
    removedDuplicate = before - items.length;
  }

  if (rules.sort !== "none") {
    const collator = new Intl.Collator("zh-CN", {
      numeric: true,
      sensitivity: "variant"
    });

    const direction = rules.sort === "asc" ? 1 : -1;

    items.sort((a, b) => {
      return direction * collator.compare(a, b);
    });
  }

  // 先计算拼接长度，避免分隔符过长时分配过多内存。
  const outputLength = items.reduce((sum, item) => {
    return sum + item.length;
  }, 0) + Math.max(0, items.length - 1) * rules.joinBy.length;

  if (outputLength > MAX_TEXT_LENGTH) {
    throw new Error(`处理结果不能超过 ${MAX_TEXT_LENGTH.toLocaleString("zh-CN")} 个字符，请减少输入内容或缩短输出分隔符。`);
  }

  return {
    value: items.join(rules.joinBy),
    inputItems,
    outputItems: items.length,
    removedEmpty,
    removedDuplicate
  };
}

export {
  MAX_TEXT_SEPARATOR_LENGTH, defaultTextRules, countText, processText
};
export type { ITextRules };
