/** 使用本机解码器读取照片，从同一张预览生成轮廓像素和通用检测输入。 */
import {
  APPEARANCE_SIZE,
  fitImageSize,
  fitModelFrame,
  MODEL_SIZE
} from "./object-count.ts";
import {
  withTimeout
} from "./timeout.ts";

/**
 * 使用 load/error 事件兼容缺少 decode 或 decode 不返回的内置浏览器。
 * Blob 地址被拒绝时只重试一次本地文件读取，避免重复解码大图或在失败后长时间占用相机文件。
 * @param file 用户选择的照片或历史记录中的图片。
 * @param signal 更换图片、取消识别和离开页面时中止加载。
 * @returns 可绘制的图像。用完后调用方应移除 src 释放解码内存。
 */
async function decodePhoto(file: Blob, signal?: AbortSignal): Promise<HTMLImageElement> {
  const image = new Image();

  let url = "";

  let reader: FileReader | undefined;

  let unsubscribe: (() => void) | undefined;

  let loaded = false;

  try {
    const loading = new Promise<void>((resolve, reject) => {
      const failed = (): void => {
        reject(new Error("无法解码图片"));
      };

      if (signal?.aborted) {
        failed();

        return;
      }

      signal?.addEventListener("abort", failed);

      const onLoad = (): void => {
        if (image.naturalWidth && image.naturalHeight) {
          resolve();
        } else {
          failed();
        }
      };

      /**
       * 部分 WebView 无法访问本机 Blob URL，改用系统 FileReader。回退失败时直接结束。
       * @returns {void} 无返回值。
       */
      const readFile = (): void => {
        if (reader) {
          failed();

          return;
        }

        try {
          reader = new FileReader();
          reader.addEventListener("error", failed);
          reader.addEventListener("abort", failed);
          reader.addEventListener("load", () => {
            if (typeof reader?.result === "string" && !signal?.aborted) {
              image.src = reader.result;
            } else {
              failed();
            }
          });
          reader.readAsDataURL(file);
        } catch {
          failed();
        }
      };

      image.addEventListener("load", onLoad);
      image.addEventListener("error", readFile);

      unsubscribe = () => {
        signal?.removeEventListener("abort", failed);
        image.removeEventListener("load", onLoad);
        image.removeEventListener("error", readFile);
      };

      try {
        url = URL.createObjectURL(file);
        image.src = url;
      } catch {
        readFile();
      }
    });

    await withTimeout(loading, 15_000, "读取照片超时");
    loaded = true;

    return image;
  } finally {
    unsubscribe?.();

    if (reader && reader.readyState === FileReader.LOADING) {
      reader.abort();
    }

    if (!loaded) {
      image.removeAttribute("src");
    }

    if (url) {
      URL.revokeObjectURL(url);
    }
  }
}

/**
 * 在普通二维画布缩小一次，避开手机内核中位图创建、跨线程转移和离屏画布支持不一致的问题。
 * @param source 当前没有叠加标记的预览。
 * @param model 为 true 时按模型输入补灰边，否则保持原比例供轮廓算法使用。
 * @returns 与画布内存独立的 RGBA 像素，可安全转移给工作线程。
 */
function readPixels(source: HTMLCanvasElement, model = false): ImageData {
  const canvas = document.createElement("canvas");

  const size = fitImageSize(source, APPEARANCE_SIZE);

  canvas.width = model ? MODEL_SIZE : size.width;
  canvas.height = model ? MODEL_SIZE : size.height;

  try {
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("无法创建识别画布，请关闭其他页面或换用较小的图片。");
    }

    if (model) {
      const frame = fitModelFrame(source.width, source.height);

      context.fillStyle = "#808080";
      context.fillRect(0, 0, MODEL_SIZE, MODEL_SIZE);
      context.drawImage(source, frame.x, frame.y, frame.width, frame.height);
    } else {
      context.drawImage(source, 0, 0, size.width, size.height);
    }

    return context.getImageData(0, 0, canvas.width, canvas.height);
  } finally {

    // iOS 可能延迟回收已脱离 DOM 的画布，主动归还占用的像素缓冲区。
    canvas.width = 0;
    canvas.height = 0;
  }
}

export {
  decodePhoto, readPixels
};
