/** 用浏览器的图片解码器读取本机照片，并为缺少离屏画布的移动端准备计数像素。 */
import {
  APPEARANCE_SIZE,
  fitImageSize
} from "./object-count.ts";
import type {
  TCountRequest
} from "../workers/object-count-worker.ts";

/**
 * 通过临时地址加载照片或历史图片，避免要求浏览器能从文件创建完整的 ImageBitmap。
 * @param file 用户选择的文件或本地历史图片。
 * @returns 可直接绘制到预览画布的图像，成功和失败都会释放临时地址。
 */
async function decodePhoto(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);

  const image = new Image();

  try {
    image.src = url;
    await image.decode();

    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 正常时让工作线程按需缩放。无法转移位图时在页面内缩小一次，只发送局部算法所需的像素。
 * @param canvas 当前无标记的预览画布。
 * @param modelAssetPath 同源通用检测模型的地址。
 * @returns 位图请求或可在没有 OffscreenCanvas 时处理的像素请求。
 */
async function prepareInput(canvas: HTMLCanvasElement, modelAssetPath: string): Promise<TCountRequest> {
  if (typeof OffscreenCanvas === "function" && typeof createImageBitmap === "function") {
    try {
      return {
        bitmap: await createImageBitmap(canvas),
        modelAssetPath
      };
    } catch {

      // 部分移动浏览器可以解码图片，但无法从画布创建可转移的位图。
    }
  }

  const {
    width, height
  } = fitImageSize(canvas, APPEARANCE_SIZE);

  const small = document.createElement("canvas");

  small.width = width;
  small.height = height;
  const context = small.getContext("2d");

  if (!context) {
    throw new Error("浏览器无法创建计数画布。");
  }

  context.drawImage(canvas, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);

  small.width = 0;

  return {
    pixels
  };
}

export {
  decodePhoto, prepareInput
};
