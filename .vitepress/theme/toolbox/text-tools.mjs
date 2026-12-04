/**
 * 文本处理核心：分隔、去空白、删空项、大小写、去重、排序、拼接按固定顺序执行。
 * 去重保留首次出现位置；拼接前检查结果长度，避免自定义分隔符导致内存异常增长。
 */
import { MAX_TEXT_LENGTH } from './utilities.mjs';

export const MAX_TEXT_SEPARATOR_LENGTH = 32;

export const defaultTextRules = () => ({
  trim: false,
  removeEmpty: false,
  deduplicate: false,
  sort: 'none',
  letterCase: 'none',
  splitBy: '\n',
  joinBy: '\n',
});

const lineBreak = /\r\n|\r|\n/;

/** Count Unicode code points and logical lines, including a trailing blank line. */
export function countText(text) {
  let characters = 0;
  for (const _character of text) characters++;
  return { characters, lines: text.length ? text.split(lineBreak).length : 0 };
}

function validateSeparator(separator, label) {
  if (typeof separator !== 'string' || separator.length === 0) throw new Error(`请输入${label}。`);
  if (separator.length > MAX_TEXT_SEPARATOR_LENGTH) throw new Error(`${label}最多支持 ${MAX_TEXT_SEPARATOR_LENGTH} 个字符。`);
}

/**
 * Process a list of literal text items without modifying the original text.
 * Rules run in this fixed order: split, trim, remove empty items, change case,
 * deduplicate (keeping the first match), sort, and join.
 */
export function processText(text, options = {}) {
  if (typeof text !== 'string') throw new Error('输入内容必须是文本。');
  if (text.length > MAX_TEXT_LENGTH) throw new Error(`输入内容不能超过 ${MAX_TEXT_LENGTH.toLocaleString('zh-CN')} 个字符。`);
  const rules = { ...defaultTextRules(), ...options };
  validateSeparator(rules.splitBy, '输入分隔符');
  validateSeparator(rules.joinBy, '输出分隔符');
  if (!['none', 'asc', 'desc'].includes(rules.sort)) throw new Error('请选择有效的排序方式。');
  if (!['none', 'upper', 'lower'].includes(rules.letterCase)) throw new Error('请选择有效的大小写转换方式。');

  let items = text === '' ? [] : text.split(rules.splitBy === '\n' ? lineBreak : rules.splitBy);
  const inputItems = items.length;
  let removedEmpty = 0;
  let removedDuplicate = 0;

  if (rules.trim) items = items.map(item => item.trim());
  if (rules.removeEmpty) {
    const before = items.length;
    items = items.filter(item => item.trim().length > 0);
    removedEmpty = before - items.length;
  }
  if (rules.letterCase === 'upper') items = items.map(item => item.toUpperCase());
  if (rules.letterCase === 'lower') items = items.map(item => item.toLowerCase());
  if (rules.deduplicate) {
    const before = items.length;
    items = [...new Set(items)];
    removedDuplicate = before - items.length;
  }
  if (rules.sort !== 'none') {
    const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'variant' });
    const direction = rules.sort === 'asc' ? 1 : -1;
    items.sort((a, b) => direction * collator.compare(a, b));
  }

  // Calculate output size before joining to avoid unexpectedly large allocations.
  const outputLength = items.reduce((sum, item) => sum + item.length, 0) + Math.max(0, items.length - 1) * rules.joinBy.length;
  if (outputLength > MAX_TEXT_LENGTH) throw new Error(`处理结果不能超过 ${MAX_TEXT_LENGTH.toLocaleString('zh-CN')} 个字符，请减少输入内容或缩短输出分隔符。`);
  return { value: items.join(rules.joinBy), inputItems, outputItems: items.length, removedEmpty, removedDuplicate };
}
