/** 按需加载本站 EfficientDet-Lite2。独立线程与同源兼容文档共用此入口，不在工具页全局挂载 SDK。 */
import {
  ObjectDetector
} from "@mediapipe/tasks-vision";
import loader from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import binary from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";

import {
  countObjects,
  MIN_CONFIDENCE
} from "../utils/object-count.ts";
import type {
  TModelWindow
} from "../utils/engines.ts";
import type {
  ICountInput,
  TCountResponse
} from "../utils/recognition.ts";

const inWorker = typeof document === "undefined";

const port = inWorker ? globalThis as unknown as DedicatedWorkerGlobalScope : (window as TModelWindow).countPort;

const base = inWorker ? location.href : document.baseURI;

/**
 * 只允许 SDK 读取本站资源。用流统计已读取的字节，不再为进度额外复制一份模型。
 * @param send 把资源加载进度发给本次任务。
 * @returns {void} 无返回值。
 */
function monitorDownloads(send: (response: TCountResponse) => void): void {
  const scope = globalThis;

  const load = scope.fetch.bind(scope);

  let bytes = 0;

  let reported = 0;

  scope.fetch = async (input, options): Promise<Response> => {
    const request = new Request(input, options);

    if (request.method !== "GET" || new URL(request.url).origin !== new URL(base).origin) {
      throw new Error("仅允许读取本站模型资源。");
    }

    const response = await load(request, {
      mode: "same-origin",
      redirect: "error",

      // 运行库地址带产物指纹，尽量复用本机缓存。模型沿用站点的缓存校验规则。
      cache: request.url.endsWith(".wasm") ? "force-cache" : "default"
    });

    if (!response.ok) {
      throw new Error("本站资源加载失败。");
    }

    send({
      stage: "loading",
      bytes
    });

    const {
      body
    } = response;

    if (!body?.getReader || typeof ReadableStream !== "function") {
      return response;
    }

    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

    try {

      // 只在下游请求字节时读取。旧内核不支持以流构造响应时，原响应尚未被锁定，仍可直接使用。
      const stream = new ReadableStream<Uint8Array>({

        /**
         * 按下游需求读取数据，以 128 KiB 为上报间隔，避免下载过程中频繁触发页面更新。
         * @param controller 将原始字节传给运行库的流控制器。
         * @returns 当前数据块已入队或数据流已结束。
         */
        async pull(controller) {
          reader ??= body.getReader();

          const chunk = await reader.read();

          if (chunk.done) {
            controller.close();

            return;
          }

          bytes += chunk.value.byteLength;

          if (bytes - reported >= 128 * 1024) {
            reported = bytes;
            send({
              stage: "loading",
              bytes
            });
          }

          controller.enqueue(chunk.value);
        },

        /**
         * 运行库停止消费响应时，连同底层读取一起取消。
         * @returns 已开始读取时等待取消，尚未读取时无需清理。
         */
        cancel() {
          return reader?.cancel();
        }
      }, {
        highWaterMark: 0
      });

      return new Response(stream, {
        headers: response.headers
      });
    } catch {
      return response;
    }
  };
}

/**
 * 开发服务器使用模块线程，需要与 import() 配套的加载器。正式构建与兼容文档均使用经典脚本。
 * @returns 与当前加载方式匹配的一组同源加载器与二进制地址。
 */
async function modelFiles(): Promise<{
  wasmLoaderPath: string;
  wasmBinaryPath: string;
}> {
  if (import.meta.env.DEV && inWorker) {
    const moduleLoader = await import("@mediapipe/tasks-vision/vision_wasm_module_internal.js?url");

    const moduleBinary = await import("@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url");

    return {
      wasmLoaderPath: moduleLoader.default,
      wasmBinaryPath: moduleBinary.default
    };
  }

  return {
    wasmLoaderPath: new URL(loader, base).href,
    wasmBinaryPath: new URL(binary, base).href
  };
}

/**
 * 先检测当前环境的真实绘图能力，再允许下载模型。向 SDK 显式传入画布，避免根据手机 UA 误选 document。
 * @param target 与计数页面独享的通信端口。
 * @returns {void} 无返回值。
 */
function start(target: MessagePort | DedicatedWorkerGlobalScope): void {
  const send = (response: TCountResponse): void => {
    target.postMessage(response);
  };

  try {
    const canvas = inWorker ? new OffscreenCanvas(1, 1) : document.createElement("canvas");

    if (!canvas.getContext("webgl2")) {
      send({
        stage: "unavailable"
      });

      return;
    }

    monitorDownloads(send);

    target.addEventListener("message", async (event: Event) => {
      const {
        data
      } = event as MessageEvent<ICountInput>;

      let detector: ObjectDetector | undefined;

      try {
        const files = await modelFiles();

        detector = await ObjectDetector.createFromOptions(files, {
          canvas,
          baseOptions: {
            modelAssetPath: new URL(data.modelAssetPath, base).href,
            crossOriginStorage: false
          },
          runningMode: "IMAGE",
          scoreThreshold: MIN_CONFIDENCE / 100
        });
        send({
          stage: "inference"
        });

        const {
          pixels
        } = data;

        const image = new ImageData(pixels.data, pixels.width, pixels.height);

        const {
          detections
        } = detector.detect(image);

        send({
          result: countObjects(detections, data.frame, MIN_CONFIDENCE)
        });
      } catch {
        send({
          error: detector ? "通用识别失败，请裁剪图片后重试。" : "模型加载失败，请检查网络后重新识别，或用系统浏览器打开。"
        });
      } finally {
        detector?.close();
      }
    });

    if ("start" in target) {
      target.start();
    }

    send({
      stage: "ready"
    });
  } catch {
    send({
      stage: "unavailable"
    });
  }
}

if (port) {
  start(port);
}
