/** 管理单张图片的识别阶段、无响应恢复与取消。先处理本地像素，再按需启用通用模型。 */
import {
  detectAutomaticPartsSteps
} from "./part-count.ts";
import {
  fitModelFrame,
  summarizeBoxes
} from "./object-count.ts";
import type {
  ICountSummary
} from "./object-count.ts";
import {
  readPixels
} from "./image-input.ts";

interface ICountInput {
  pixels: ImageData;
  frame: ReturnType<typeof fitModelFrame>;
  modelAssetPath: string;
}

type TCountResponse = { stage: "ready" | "unavailable" | "inference" } | {
  stage: "loading";
  bytes: number;
} | { result: ICountSummary | null } | { error: string };

type TEngine = "appearance" | "model" | "frame";

interface IConnection {
  port: Worker | MessagePort;
  close: () => void;
}

interface ICountJob {
  canvas: HTMLCanvasElement;
  modelAssetPath: string;
  signal: AbortSignal;
  connect: (engine: TEngine) => IConnection;
  progress: (text: string) => void;
}

const MODEL_UNAVAILABLE = "当前浏览器无法运行通用识别。可将物体分开放在纯色背景上或正对端面拍摄，也可用系统浏览器打开后重试。";

const LOADING_FAILED = "通用模型加载中断。请检查网络后点「重新识别」，或用系统浏览器打开。";

const CANCELLED = "已取消识别。";

/** 仅环境或通信故障允许更换运行方式，算法明确返回的错误不能当作零个物体。 */
class EngineUnavailable extends Error {}

/**
 * 当前安装的两个模型运行库均使用 WASM SIMD。先用极小的向量指令探测，避免下载后才发现无法执行。
 * @returns 能否加载本站的 WebAssembly 模块。
 */
function supportsModel(): boolean {
  try {
    return typeof fetch === "function" && WebAssembly.validate(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11));
  } catch {
    return false;
  }
}

/**
 * 解码结果在主页面保留。某些内核只支持复制普通数组，无法转移 ImageData 本身。
 * @param port 仅供本次请求使用的线程或消息通道。
 * @param job 含预览和本站资源路径的任务。
 * @param model 轮廓和模型使用不同的图像尺寸。
 * @returns {void} 无返回值。
 */
function sendPixels(port: Worker | MessagePort, job: ICountJob, model: boolean): void {
  const {
    data, width, height
  } = readPixels(job.canvas, model);

  const input: ICountInput = {
    pixels: {
      width,
      height,
      data,
      colorSpace: "srgb"
    },
    frame: fitModelFrame(job.canvas.width, job.canvas.height),
    modelAssetPath: job.modelAssetPath
  };

  try {
    port.postMessage(input, [
      data.buffer
    ]);
  } catch (error) {
    if (!data.byteLength) {
      throw error;
    }

    port.postMessage(input);
  }
}

/**
 * 一次请求独占通信端口，旧线程迟到或连续换图时不会串入下一次结果。
 * @param job 当前可取消的任务。
 * @param engine 本地轮廓线程、模型线程或兼容画布。
 * @returns 分组结果。仅当轮廓不可靠时返回 null。
 */
async function runEngine(job: ICountJob, engine: TEngine): Promise<ICountSummary | null> {
  const {
    signal, progress
  } = job;

  const model = engine !== "appearance";

  let connection: IConnection;

  try {
    connection = job.connect(engine);
  } catch {
    throw new EngineUnavailable(MODEL_UNAVAILABLE);
  }

  const {
    port
  } = connection;

  let timer: ReturnType<typeof setTimeout> | undefined;

  let deadline: ReturnType<typeof setTimeout> | undefined;

  let unsubscribe: (() => void) | undefined;

  try {
    return await new Promise<ICountSummary | null>((resolve, reject) => {
      const unavailable = (): void => {
        reject(new EngineUnavailable(MODEL_UNAVAILABLE));
      };

      const cancel = (): void => {
        reject(new Error(CANCELLED));
      };

      if (signal.aborted) {
        cancel();

        return;
      }

      signal.addEventListener("abort", cancel);
      port.addEventListener("messageerror", unavailable);

      if ("onerror" in port) {
        port.addEventListener("error", unavailable);
      }

      // 从创建线程开始计时，包括部分内核吞掉 Worker 异常、从不发出任何事件的情况。
      timer = setTimeout(unavailable, model ? 7000 : 2500);
      let ready = false;

      /**
       * 按阶段重设无进度计时器。模型只在有下载进度时延长等待时间。
       * @param event 当前端口发送的状态、结果或错误。
       * @returns {void} 无返回值。
       */
      const receive = (event: Event): void => {
        const {
          data
        } = event as MessageEvent<TCountResponse>;

        if (signal.aborted) {
          return;
        }

        if (!data || typeof data !== "object") {
          unavailable();

          return;
        }

        if ("error" in data) {
          reject(new Error(data.error));

          return;
        }

        if ("result" in data) {
          resolve(data.result);

          return;
        }

        clearTimeout(timer);

        if (data.stage === "ready" && !ready) {
          ready = true;

          try {
            sendPixels(port, job, model);
          } catch {
            unavailable();

            return;
          }

          if (!model) {
            timer = setTimeout(unavailable, 8000);

            return;
          }

          // 有持续进度时允许慢速网络加载，仍限制累计耗时，避免少量数据让页面永久等待。
          deadline = setTimeout(() => {
            reject(new Error(LOADING_FAILED));
          }, 75_000);
        } else if (data.stage === "inference") {
          clearTimeout(deadline);
          progress("正在本机识别物体…");
          timer = setTimeout(() => {
            reject(new Error("本机推理时间过长，请裁剪图片或关闭其他页面后重试。"));
          }, 15_000);

          return;
        } else if (data.stage !== "loading") {
          unavailable();

          return;
        }

        const bytes = data.stage === "loading" ? data.bytes : 0;

        progress(bytes ? `正在加载通用模型，已读取 ${(bytes / 1024 / 1024).toFixed(1)} MB…` : "正在加载通用模型，首次约 22 MB…");
        timer = setTimeout(() => {
          reject(new Error(LOADING_FAILED));
        }, 18_000);
      };

      unsubscribe = () => {
        signal.removeEventListener("abort", cancel);
        port.removeEventListener("message", receive);
        port.removeEventListener("messageerror", unavailable);
        port.removeEventListener("error", unavailable);
      };

      port.addEventListener("message", receive);

      if ("start" in port) {
        port.start();
      }
    });
  } finally {
    clearTimeout(timer);
    clearTimeout(deadline);

    unsubscribe?.();
    connection.close();
  }
}

/**
 * 内置浏览器禁用线程或线程卡住时，按照相同精度分段运行。每帧让出执行权以便绘制状态和响应取消。
 * @param job 当前图片任务。
 * @returns 与轮廓线程相同的结果，null 继续交给通用识别。
 */
async function runLocally(job: ICountJob): Promise<ICountSummary | null> {
  job.progress("正在本机分步分析轮廓和端面…");
  const steps = detectAutomaticPartsSteps(readPixels(job.canvas));

  const started = performance.now();

  let lastYield = started;

  while (!job.signal.aborted) {
    const step = steps.next();

    if (step.done) {
      return step.value && summarizeBoxes(step.value);
    }

    const now = performance.now();

    if (now - started > 20_000) {
      throw new Error("图片细节过多，请裁剪到需要计数的区域后重试。");
    }

    if (now - lastYield >= 12) {
      // eslint-disable-next-line no-await-in-loop -- 下一段依赖当前生成器状态，按时间片让出主线程。
      await new Promise(resolve => {
        setTimeout(resolve, 0);
      });
      lastYield = performance.now();
    }
  }

  throw new Error(CANCELLED);
}

/**
 * 按真实运行能力选择路径。网络、推理或计数上限错误直接反馈，避免重复下载或用猜测的数量覆盖历史。
 * @param job 预览、取消信号、通信入口与进度回调。
 * @returns 当前图片的最终计数结果。
 */
async function recognize(job: ICountJob): Promise<ICountSummary> {
  job.progress("正在分析轮廓和端面…");
  let result: ICountSummary | null;

  try {
    result = await runEngine(job, "appearance");
  } catch (error) {
    if (job.signal.aborted || !(error instanceof EngineUnavailable)) {
      throw error;
    }

    result = await runLocally(job);
  }

  if (result) {
    return result;
  }

  if (job.signal.aborted || !supportsModel()) {
    throw new Error(MODEL_UNAVAILABLE);
  }

  job.progress("正在准备通用识别…");

  try {
    result = await runEngine(job, "model");
  } catch (error) {
    if (job.signal.aborted || !(error instanceof EngineUnavailable)) {
      throw error;
    }

    result = await runEngine(job, "frame");
  }

  if (!result) {
    throw new Error(MODEL_UNAVAILABLE);
  }

  return result;
}

export {
  recognize, supportsModel
};
export type {
  IConnection, ICountInput, TCountResponse, TEngine
};
