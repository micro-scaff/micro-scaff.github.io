/** 在独立线程比较代码或 JSON，将差异结果或错误信息返回给对比工作区。 */
import {
  compareDiff
} from "../utils/diff.ts";
import type {
  TDiffMode,
  IDiffResult
} from "../utils/diff.ts";

interface IDiffWorkerRequest {
  before: string;
  after: string;
  mode: TDiffMode;
}

type TDiffWorkerResponse = {
  ok: true;
  result: IDiffResult;
} | {
  ok: false;
  error: string;
};

/**
 * 执行一次本地对比，保留对比模块给出的输入错误信息。
 * @param event 两侧原文和对比模式。
 * @returns {void} 无返回值
 */
function compare(event: MessageEvent<IDiffWorkerRequest>): void {
  try {
    const {
      before, after, mode
    } = event.data;

    const result = compareDiff(before, after, {
      mode
    });

    postMessage({
      ok: true,
      result
    } satisfies TDiffWorkerResponse);
  } catch (error) {
    postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "对比失败，请重试。"
    } satisfies TDiffWorkerResponse);
  }
}

addEventListener("message", compare);

export type {
  IDiffWorkerRequest,
  TDiffWorkerResponse
};
