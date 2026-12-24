/** 在浏览器中进行 URL 百分号编码和 UTF-8 Base64 编解码，限制转换前后的输入长度。 */
import {
  limited,
  MAX_TEXT_LENGTH
} from "../../utils/text.ts";

type TEncodingMode = "url" | "base64";
type TEncodingDirection = "encode" | "decode";

const MAX_ENCODED_TEXT_LENGTH = MAX_TEXT_LENGTH * 9;

/**
 * 将文本按 UTF-8 编码，分块转为 Base64。
 * @param text 待编码的文本。
 * @returns 标准 Base64 字符串。
 */
function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(limited(text));

  let binary = "";

  const chunkSize = 8192;

  for (let start = 0; start < bytes.length; start += chunkSize) {
    binary += String.fromCodePoint(...bytes.subarray(start, start + chunkSize));
  }

  // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- 兼容尚未提供 Uint8Array.toBase64 的浏览器。
  return btoa(binary);
}

/**
 * 校验 Base64 后严格按 UTF-8 解码。
 * @param text 允许包含空白或省略尾部填充的 Base64 字符串。
 * @returns 解码后的文本。
 */
function decodeBase64(text: string): string {
  let input = limited(text, MAX_ENCODED_TEXT_LENGTH).replaceAll(/\s/g, "");

  if (!(/^[A-Z0-9+/]*={0,2}$/i).test(input) || input.length % 4 === 1 || (input.includes("=") && input.length % 4 !== 0)) {
    throw new Error("请输入有效的标准 Base64 文本。");
  }

  input = input.padEnd(Math.ceil(input.length / 4) * 4, "=");

  try {
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- 兼容尚未提供 Uint8Array.fromBase64 的浏览器。
    const binary = atob(input);

    const bytes = Uint8Array.from(binary, char => {
      return char.codePointAt(0) ?? 0;
    });

    // 这里解码的是用户输入的文本，开头的 U+FEFF 也属于原文，不能按文件签名剥离。
    return new TextDecoder("utf-8", {
      ignoreBOM: true,
      fatal: true
    }).decode(bytes);
  } catch {
    throw new Error("Base64 内容无效或解码后不是 UTF-8 文本。");
  }
}

/**
 * 统一校验编码转换操作及输入长度。
 * @param text 待转换的文本。
 * @param mode URL 或 Base64 编码方式。
 * @param direction 编码或解码方向。
 * @returns 转换后的文本。
 */
function transformEncoding(text: string, mode: TEncodingMode, direction: TEncodingDirection): string {
  if (direction !== "encode" && direction !== "decode") {
    throw new Error("请选择编码或解码。");
  }

  limited(text, direction === "decode" ? MAX_ENCODED_TEXT_LENGTH : MAX_TEXT_LENGTH);

  if (mode === "base64") {
    return direction === "encode" ? encodeBase64(text) : decodeBase64(text);
  }

  if (mode !== "url") {
    throw new Error("请选择编码类型。");
  }

  try {
    return direction === "encode" ? encodeURIComponent(text) : decodeURIComponent(text);
  } catch {
    throw new Error("文本或 URL 百分号编码无效。");
  }
}

export {
  decodeBase64, encodeBase64, MAX_ENCODED_TEXT_LENGTH, transformEncoding
};
export type {
  TEncodingDirection, TEncodingMode
};
