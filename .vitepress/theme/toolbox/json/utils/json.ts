/** 负责 JSON 校验、格式化和压缩，校验时保留原始文本。 */
import {
  limited
} from "../../utils/text.ts";

type TJsonAction = "validate" | "format" | "compress";

/**
 * 校验 JSON，并按所选方式输出。
 * @param text 原始 JSON 文本。
 * @param action 校验、格式化或压缩操作。
 * @returns 仅校验时返回原文，否则返回重新序列化的 JSON。
 */
function transformJson(text: string, action: TJsonAction): string {
  const value: unknown = JSON.parse(limited(text));

  if (action === "validate") {
    return text;
  }

  if (action !== "format" && action !== "compress") {
    throw new Error("请选择 JSON 操作。");
  }

  return JSON.stringify(value, null, action === "format" ? 2 : 0);
}

export { transformJson };
export type { TJsonAction };
