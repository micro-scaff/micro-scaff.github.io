/** 管理计数记录的创建和更新，仅在确认存储空间不足时逐条替换最早的本地记录。 */
import {
  formatDateInput
} from "../../utils/date.ts";
import type {
  ICountSummary
} from "./object-count.ts";
import {
  checkHistoryStorage,
  countHistoryRepository
} from "./indexed-db.ts";
import {
  withTimeout
} from "./timeout.ts";
import {
  snapshotImages
} from "./image-storage.ts";
import type {
  TCountImages
} from "./image-storage.ts";
import type {
  ICountHistory,
  ICountHistoryRepository
} from "../types.ts";

/**
 * 统一使用本机时间显示最近一次识别的年月日时分秒。
 * @param timestamp 毫秒时间戳。
 * @returns 精确到秒的本地时间。
 */
function formatHistoryTime(timestamp: number): string {
  return formatDateInput(new Date(timestamp)).slice(0, 19);
}

/**
 * 为新图片创建独立记录，重新识别同一张图片时保留标识及首次识别时间。
 * @param fileName 图片原有文件名。
 * @param result 当前识别结果，包含空结果。
 * @param images 详情图片、尺寸和缩略图。
 * @param previous 当前图片上一次保存的记录。
 * @param now 本次识别完成时的毫秒时间戳。
 * @returns 可直接写入本机的记录。
 */
function createHistoryRecord(
    fileName: string,
    result: ICountSummary,
    images: TCountImages,
    previous?: ICountHistory,
    now = Date.now()
): ICountHistory {
  return {
    id: previous?.id ?? crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join("-"),
    fileName,
    createdAt: previous?.createdAt ?? now,
    updatedAt: Math.max(now, previous?.updatedAt ?? now),
    revision: (previous?.revision ?? 0) + 1,
    count: result.boxes.length,
    groupCount: result.groups.length,
    result,
    algorithmVersion: "1",
    image: images.image,
    thumbnail: images.thumbnail,
    imageWidth: images.imageWidth,
    imageHeight: images.imageHeight
  };
}

/**
 * 判断本次写入是否因存储配额不足失败，权限错误、解码错误等不得触发清理。
 * @param error 写入时捕获的异常。
 * @returns 是否收到存储空间不足的错误。
 */
function isQuotaError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "QuotaExceededError";
}

/**
 * 单张图片超过整个站点配额时，替换已有记录也无法保存。
 * 仅在写入已报配额不足时调用。估算接口缺失、报错或超时均以实际写入结果为准。
 * @param record 本次准备保存的计数记录。
 * @returns 图片与缩略图是否可能放入站点总配额。
 */
async function fitsSiteQuota(record: ICountHistory): Promise<boolean> {
  try {
    const pending = typeof navigator === "undefined" ? undefined : navigator.storage?.estimate?.();

    if (!pending) {
      return true;
    }

    const {
      quota
    } = await withTimeout(pending, 2000, "检查本地存储空间超时。");

    return quota === undefined || record.image.size + record.thumbnail.size <= quota;
  } catch {
    return true;
  }
}

/**
 * 先正常写入，只有空间不足才每次腾出一条记录并重试。删除提交后再写，成功即停止。
 * @param record 已编码的记录，所有重试共用同一张图片和标识。
 * @param repository 提供写入与按时间移除操作的计数历史仓库。
 * @param onRotation 每次移除提交后通知已移除的总数，便于写入失败时也能提示用户。
 * @returns 成功写入前实际替换的记录数，没有可替换记录时继续抛出配额错误。
 */
async function saveWithRotation(
    record: ICountHistory,
    repository: Pick<ICountHistoryRepository, "save" | "removeOldest">,
    onRotation?: (removed: number) => void
): Promise<number> {
  let removed = 0;

  /* eslint-disable no-await-in-loop -- 必须等待上一笔事务提交再判断是否还要腾出空间，并行删除会误删历史。 */
  while (true) {
    try {
      await repository.save(record);

      return removed;
    } catch (error) {
      if (!isQuotaError(error) || (removed === 0 && !await fitsSiteQuota(record))) {
        throw error;
      }

      if (!await repository.removeOldest(record)) {
        throw error;
      }

      removed++;
      onRotation?.(removed);
    }
  }
  /* eslint-enable no-await-in-loop */
}

/**
 * 首次计数截取画布，重新识别时复用原图与缩略图，避免重复压缩和保存标记。
 * @param canvas 当前图片的预览画布。
 * @param fileName 当前图片文件名。
 * @param result 本次识别的分组和标记。
 * @param previous 当前图片已有的记录。
 * @param onRotation 空间不足时通知本次已移除的历史条数。
 * @returns 完成事务提交的本机记录。
 */
async function saveHistory(
    canvas: HTMLCanvasElement,
    fileName: string,
    result: ICountSummary,
    previous?: ICountHistory,
    onRotation?: (removed: number) => void
): Promise<ICountHistory> {

  // 缺少本地存储时直接提示，不为无法持久化的图片分配额外画布和编码缓冲区。
  checkHistoryStorage();
  const now = Date.now();

  const images = previous ?? await snapshotImages(canvas);

  const record = createHistoryRecord(fileName, result, images, previous, now);

  await saveWithRotation(record, countHistoryRepository, onRotation);

  // 以后如需上传，可在本地保存成功后从这里接入服务端。
  // record 包含记录标识、版本、图片、缩略图和计数结果。上传失败应保留本地记录。
  return record;
}

export {
  createHistoryRecord, formatHistoryTime, isQuotaError, saveHistory, saveWithRotation
};
