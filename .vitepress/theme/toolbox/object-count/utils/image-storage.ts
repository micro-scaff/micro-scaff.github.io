/** 从未叠加标记的预览画布等比生成本地详情图和列表缩略图。 */
import {
  fitImageSize
} from "./object-count.ts";
import type {
  ICountHistory
} from "../types.ts";

type TCountImages = Pick<ICountHistory, "image" | "thumbnail" | "imageWidth" | "imageHeight">;

/**
 * 编码当前帧，编码失败时由计数页面提示用户，保留本次识别结果。
 * @param canvas 要保存的画布。
 * @param type 图片编码格式，详情图使用无损 PNG 以便再次计数。
 * @returns 画布当前内容的二进制副本。
 */
function encode(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("无法保存当前图片。"));
      }
    }, type, 0.82);
  });
}

/**
 * 取同一帧的两个快照，缩略图长边限制为 120 像素，且不放大小图。
 * @param canvas 最长边已限制为 1600 像素的识别预览。
 * @returns 用于详情和列表的两张图片及预览尺寸。
 */
async function snapshotImages(canvas: HTMLCanvasElement): Promise<TCountImages> {
  const {
    width, height
  } = canvas;

  const size = fitImageSize(canvas, 120);

  const small = document.createElement("canvas");

  small.width = size.width;
  small.height = size.height;
  const context = small.getContext("2d");

  if (!context) {
    throw new Error("无法生成缩略图。");
  }

  context.drawImage(canvas, 0, 0, small.width, small.height);

  // 在首次等待前同时启动两个编码任务，避免快速换图时读到下一张图。
  const [
    image,
    thumbnail
  ] = await Promise.all([
    encode(canvas, "image/png"),
    encode(small, "image/webp")
  ]);

  return {
    image,
    thumbnail,
    imageWidth: width,
    imageHeight: height
  };
}

export { snapshotImages };
export type { TCountImages };
