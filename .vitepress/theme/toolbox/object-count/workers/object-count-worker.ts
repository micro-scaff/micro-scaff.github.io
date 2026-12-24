/** 在独立线程处理位图或移动端预缩放像素。仅在需要通用检测时初始化本机模型。 */
import {
  ObjectDetector
} from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_module_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url";

import {
  detectAutomaticParts
} from "../utils/part-count.ts";
import {
  APPEARANCE_SIZE,
  countObjects,
  fitImageSize,
  fitModelFrame,
  MIN_CONFIDENCE,
  MODEL_SIZE,
  summarizeBoxes
} from "../utils/object-count.ts";
import type {
  ICountSummary
} from "../utils/object-count.ts";

type TCountRequest = {
  modelAssetPath: string;
  bitmap: ImageBitmap;
} | { pixels: ImageData };

type TCountResponse = { result: ICountSummary } | { error: string };

/**
 * 创建独立的像素读取画布，避免对预览图反复缩放。
 * @param width 画布宽度，单位为像素。
 * @param height 画布高度，单位为像素。
 * @returns 可供当前线程绘制的二维上下文。
 */
function drawingContext(width: number, height: number): OffscreenCanvasRenderingContext2D {
  const context = new OffscreenCanvas(width, height).getContext("2d");

  if (!context) {
    throw new Error("浏览器无法创建识别画布。");
  }

  return context;
}

/**
 * 限制轮廓检测的输入尺寸，优先提取工业照片的分离零件和圆形端面。
 * @param bitmap 已按照片方向解码的预览位图。
 * @returns 用于分离零件和圆形端面检测的像素。
 */
function appearancePixels(bitmap: ImageBitmap): ImageData {
  const {
    width, height
  } = fitImageSize(bitmap, APPEARANCE_SIZE);

  const context = drawingContext(width, height);

  context.drawImage(bitmap, 0, 0, width, height);

  return context.getImageData(0, 0, width, height);
}

/**
 * 将网络限制和检测器生命周期限定在当前工作线程，主线程可随时取消任务。
 * @param scope 图片识别专用线程。
 * @returns {void} 无返回值
 */
function startDetector(scope: DedicatedWorkerGlobalScope): void {
  let detector: ObjectDetector | undefined;

  const loadResource = scope.fetch.bind(scope);

  /**
   * 仅允许读取本站静态资源，阻止 SDK 发送用量统计。
   * @param input SDK 请求的资源。
   * @param options 请求参数。
   * @returns 本站资源的响应。
   */
  scope.fetch = async (input, options): Promise<Response> => {
    const request = new Request(input, options);

    if (request.method !== "GET" || new URL(request.url).origin !== scope.location.origin) {
      throw new Error("图片识别仅允许读取本站资源。");
    }

    return loadResource(request, {
      mode: "same-origin"
    });
  };

  /**
   * 按 Lite2 的输入尺寸等比缩放并补边，保留原图的归一化坐标。
   * @param request 当前位图和站内模型路径。
   * @returns 去重后的分组及标记。
   */
  async function count(request: TCountRequest): Promise<ICountSummary> {
    const parts = detectAutomaticParts("pixels" in request ? request.pixels : appearancePixels(request.bitmap));

    if (parts) {
      return summarizeBoxes(parts);
    }

    if ("pixels" in request) {
      throw new Error("当前浏览器仅支持轮廓和端面计数。请正对端面拍摄、使用纯色背景，或换用支持通用检测的浏览器。");
    }

    const {
      bitmap, modelAssetPath
    } = request;

    const frame = fitModelFrame(bitmap.width, bitmap.height);

    const context = drawingContext(MODEL_SIZE, MODEL_SIZE);

    context.fillStyle = "#808080";
    context.fillRect(0, 0, MODEL_SIZE, MODEL_SIZE);
    context.drawImage(bitmap, frame.x, frame.y, frame.width, frame.height);

    try {
      detector ??= await ObjectDetector.createFromOptions(
          {
            wasmLoaderPath,
            wasmBinaryPath
          },
          {
            baseOptions: {
              modelAssetPath
            },
            runningMode: "IMAGE",
            scoreThreshold: MIN_CONFIDENCE / 100
          }
      );
      const {
        detections
      } = detector.detect(context.canvas);

      return countObjects(detections, frame, MIN_CONFIDENCE);
    } catch {
      throw new Error(detector ? "计数失败，请重试或更换图片。" : "模型加载失败，请检查网络或使用支持 WebGL 2 的浏览器重试。");
    }
  }

  /**
   * 将计数结果或错误传回主线程，并释放已转移的位图。
   * @param event 本次图片计数请求。
   * @returns 发送结果并释放位图后完成。
   */
  async function detect(event: MessageEvent<TCountRequest>): Promise<void> {
    try {
      scope.postMessage({
        result: await count(event.data)
      } satisfies TCountResponse);
    } catch (error) {
      scope.postMessage({
        error: error instanceof Error ? error.message : "无法完成计数，请更换图片。"
      } satisfies TCountResponse);
    } finally {
      if ("bitmap" in event.data) {
        event.data.bitmap.close();
      }
    }
  }

  scope.addEventListener("message", detect);
}

startDetector(globalThis as unknown as DedicatedWorkerGlobalScope);

export type {
  TCountRequest, TCountResponse
};
