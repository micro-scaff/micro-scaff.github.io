/** 为 JSON、颜色、编码和文本处理等工具统一输入长度限制。 */
const MAX_TEXT_LENGTH = 100_000;

/**
 * 校验输入长度，超出上限时中止转换。
 * @param text 待检查的文本。
 * @param max 允许的最大 UTF-16 单元数。
 * @returns 未被截断的原始输入。
 */
function limited(text: string, max = MAX_TEXT_LENGTH): string {
  if (text.length > max) {
    throw new Error(`输入内容不能超过 ${max.toLocaleString()} 个字符。`);
  }

  return text;
}

export {
  limited, MAX_TEXT_LENGTH
};
