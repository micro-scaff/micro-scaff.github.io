/** 限时打开计数历史库并执行事务，成对保存详情图与摘要，按识别时间查找可替换的记录。 */
import {
  withTimeout
} from "./timeout.ts";
import type {
  ICountHistory,
  ICountHistoryItem,
  ICountHistoryPage,
  ICountHistoryRepository,
  TCountHistoryCursor
} from "../types.ts";

type THistoryDetail = Omit<ICountHistory, keyof ICountHistoryItem> & { id: string };

const DATABASE = "micro-scaff-toolbox";

const ITEMS = "object_count_history";

const DETAILS = "object_count_details";

const RECENT = "updatedAt-id";

const STORAGE_TIMEOUT_MS = 10_000;

/**
 * 在快照编码或访问数据库之前检查存储入口。隐私模式下读取 indexedDB 本身也可能抛错。
 * @returns {void} 无返回值
 */
function checkHistoryStorage(): void {
  if (typeof indexedDB === "undefined" || !indexedDB?.open) {
    throw new Error("当前浏览器无法使用 IndexedDB，图片计数历史不可用。");
  }
}

/**
 * 首次访问时建立对象仓库和排序索引。被其他标签页阻塞时允许重试，并关闭迟到的连接。
 * @returns 当前操作专用的数据库连接。
 */
function openDatabase(): Promise<IDBDatabase> {
  let cancelled = false;

  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    checkHistoryStorage();

    const request = indexedDB.open(DATABASE, 1);

    request.addEventListener("blocked", () => {
      cancelled = true;
      reject(new Error("计数历史被其他标签页占用，请关闭旧页面后重试。"));
    });

    request.addEventListener("upgradeneeded", () => {
      if (cancelled) {
        request.transaction?.abort();

        return;
      }

      const db = request.result;

      const items = db.createObjectStore(ITEMS, {
        keyPath: "id"
      });

      items.createIndex(RECENT, [
        "updatedAt",
        "id"
      ]);
      db.createObjectStore(DETAILS, {
        keyPath: "id"
      });
    });

    request.addEventListener("error", () => {
      reject(request.error ?? new Error("无法打开图片计数历史。"));
    });

    request.addEventListener("success", () => {
      const db = request.result;

      if (cancelled) {
        db.close();

        return;
      }

      db.addEventListener("versionchange", () => {
        db.close();
      });

      resolve(db);
    });
  });

  // 排在升级请求之后时可能收不到 blocked 事件。打开请求不能直接取消，迟到的连接必须关闭。
  return withTimeout(opening, STORAGE_TIMEOUT_MS, "打开计数历史超时，请稍后重试。", () => {
    cancelled = true;
  });
}

/**
 * 同步登记本次操作的请求，等到整个事务提交后才返回。若第二次写入同步失败，主动撤销第一次写入。
 * @param mode 只读或读写模式。
 * @param schedule 在同一事务内登记操作并返回需要保留的请求。
 * @param stores 本次事务使用的对象仓库，列表查询只打开摘要仓库。
 * @returns 事务提交后可读取的请求或操作结果。
 */
async function transact<Result>(
    mode: IDBTransactionMode,
    schedule: (transaction: IDBTransaction) => Result,
    stores = [
      ITEMS,
      DETAILS
    ]
): Promise<Result> {
  const db = await openDatabase();

  try {
    const transaction = db.transaction(stores, mode);

    const completed = new Promise<Result>((resolve, reject) => {
      transaction.addEventListener("abort", () => {
        reject(transaction.error ?? new Error("计数历史操作已中止，请重试。"));
      });

      try {
        const pending = schedule(transaction);

        transaction.addEventListener("complete", () => {
          resolve(pending);
        });
      } catch (error) {
        reject(error);
        transaction.abort();
      }
    });

    // 切到后台后若事务没有返回，撤销未提交的操作并解除界面等待，超时不能触发配额轮换。
    return await withTimeout(completed, STORAGE_TIMEOUT_MS, "操作计数历史超时，请稍后重试。", () => {
      transaction.abort();
    });
  } finally {
    db.close();
  }
}

/**
 * 以相同标识写入摘要和详情，重复计数直接替换原记录。
 * @param record 包含图片和识别框的历史记录。
 * @returns 两个仓库同时提交后完成。
 */
function save(record: ICountHistory): Promise<void> {
  const {
    id, fileName, createdAt, updatedAt, count, groupCount, thumbnail, revision,
    image, imageWidth, imageHeight, result, algorithmVersion
  } = record;

  const item: ICountHistoryItem = {
    id,
    fileName,
    createdAt,
    updatedAt,
    count,
    groupCount,
    thumbnail,
    revision
  };

  const detail: THistoryDetail = {
    id,
    image,
    imageWidth,
    imageHeight,
    result,
    algorithmVersion
  };

  return transact("readwrite", transaction => {
    transaction.objectStore(ITEMS).put(item);
    transaction.objectStore(DETAILS).put(detail);
  });
}

/**
 * 在一致的只读视图中组合摘要和原图详情。
 * @param id 历史记录标识。
 * @returns 完整记录，不存在时返回 null。
 */
async function get(id: string): Promise<ICountHistory | null> {
  const {
    item, detail
  } = await transact("readonly", transaction => {
    return {
      item: transaction.objectStore(ITEMS).get(id) as IDBRequest<ICountHistoryItem | undefined>,
      detail: transaction.objectStore(DETAILS).get(id) as IDBRequest<THistoryDetail | undefined>
    };
  });

  if (!item.result || !detail.result) {
    return null;
  }

  return {
    ...item.result,
    ...detail.result
  };
}

/**
 * 使用更新时间和标识的复合索引倒序读取摘要，到达上限即停止游标。
 * @param limit 返回条数上限，传零时只读取总数。
 * @param before 上一页最后一条记录的复合游标，不包含游标对应的记录。
 * @returns 当前页的历史摘要及不受游标影响的总条数。
 */
async function list(limit: number, before?: TCountHistoryCursor): Promise<ICountHistoryPage> {
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError("历史记录条数必须是非负整数。");
  }

  const items: ICountHistoryItem[] = [];

  const total = await transact("readonly", transaction => {
    const store = transaction.objectStore(ITEMS);

    if (limit > 0) {
      const range = before ? IDBKeyRange.upperBound([
        before.updatedAt,
        before.id
      ], true) : null;

      const request = store.index(RECENT).openCursor(range, "prev");

      request.addEventListener("success", () => {
        const cursor = request.result;

        if (!cursor) {
          return;
        }

        items.push(cursor.value as ICountHistoryItem);

        if (items.length < limit) {
          cursor.continue();
        }
      });
    }

    return store.count();
  }, [
    ITEMS
  ]);

  return {
    items,
    total: total.result
  };
}

/**
 * 在同一读写事务内成对删除摘要和详情。
 * @param transaction 当前读写事务。
 * @param id 待移除的记录标识。
 * @returns {void} 无返回值
 */
function deletePair(transaction: IDBTransaction, id: IDBValidKey): void {
  transaction.objectStore(ITEMS).delete(id);
  transaction.objectStore(DETAILS).delete(id);
}

/**
 * 通过升序索引只读取键，选择和移除在同一事务中执行，避免多标签页误删已更新的记录。
 * @param incoming 正在保存的记录标识与识别时间。
 * @returns 已提交一次移除时返回 true，没有更早的可替换记录时返回 false。
 */
async function removeOldest(incoming: TCountHistoryCursor): Promise<boolean> {
  let removed = false;

  await transact("readwrite", transaction => {
    const index = transaction.objectStore(ITEMS).index(RECENT);

    const request = index.openKeyCursor();

    request.addEventListener("success", () => {
      const cursor = request.result;

      if (!cursor || (cursor.key as [number, string])[0] > incoming.updatedAt) {
        return;
      }

      if (cursor.primaryKey === incoming.id) {
        cursor.continue();

        return;
      }

      deletePair(transaction, cursor.primaryKey);
      removed = true;
    });
  });

  return removed;
}

/**
 * 原子删除摘要和图片，重复删除同一条记录也能安全完成。
 * @param id 历史记录标识。
 * @returns 删除事务提交后完成。
 */
function remove(id: string): Promise<void> {
  return transact("readwrite", transaction => {
    deletePair(transaction, id);
  });
}

/**
 * 清空计数历史的两个仓库，保留数据库结构和其他工具的数据。
 * @returns 清空事务提交后完成。
 */
function clear(): Promise<void> {
  return transact("readwrite", transaction => {
    transaction.objectStore(ITEMS).clear();
    transaction.objectStore(DETAILS).clear();
  });
}

const countHistoryRepository: ICountHistoryRepository = {
  save,
  get,
  list,
  remove,
  removeOldest,
  clear
};

export {
  checkHistoryStorage, countHistoryRepository
};
