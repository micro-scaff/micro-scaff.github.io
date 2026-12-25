/** 只执行轮廓和端面检测。生产构建将此线程内联，处理常见工业照片无需再请求任何文件。 */
import {
  detectAutomaticParts
} from "../utils/part-count.ts";
import {
  summarizeBoxes
} from "../utils/object-count.ts";
import type {
  ICountInput,
  TCountResponse
} from "../utils/recognition.ts";

const scope = globalThis as unknown as DedicatedWorkerGlobalScope;

scope.addEventListener("message", ({
  data
}: MessageEvent<ICountInput>) => {
  try {
    const parts = detectAutomaticParts(data.pixels);

    // 空数组代表确认为空的画面。仅 null 表示需要尝试通用检测。
    scope.postMessage({
      result: parts && summarizeBoxes(parts)
    } satisfies TCountResponse);
  } catch (error) {
    scope.postMessage({
      error: error instanceof Error ? error.message : "请裁剪图片后重试。"
    } satisfies TCountResponse);
  }
});

scope.postMessage({
  stage: "ready"
} satisfies TCountResponse);
