/** 在独立线程运行正则匹配，便于主线程在取消或超时时停止计算。 */
import {
  matchRegex
} from "../utils/regex.ts";
import type {
  IRegexResult
} from "../utils/regex.ts";

interface IRegexWorkerRequest {
  pattern: string;
  flags: string;
  text: string;
}

type TRegexWorkerResponse = ({ ok: true } & IRegexResult) | {
  ok: false;
  error: string;
};

/**
 * 执行一次匹配，返回匹配项与截断状态，或表达式错误信息。
 * @param event 正则表达式、标志位和待匹配文本。
 * @returns {void} 无返回值
 */
function match(event: MessageEvent<IRegexWorkerRequest>): void {
  const {
    pattern, flags, text
  } = event.data;

  try {
    postMessage({
      ok: true,
      ...matchRegex(pattern, flags, text)
    } satisfies TRegexWorkerResponse);
  } catch (error) {
    postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "匹配失败。"
    } satisfies TRegexWorkerResponse);
  }
}

addEventListener("message", match);

export type {
  IRegexWorkerRequest,
  TRegexWorkerResponse
};
