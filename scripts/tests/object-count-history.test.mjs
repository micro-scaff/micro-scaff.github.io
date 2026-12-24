/** 验证图片计数历史的标识、结果摘要、重识别版本、时间显示和存储空间轮换。 */
import {
  test
} from "node:test";
import assert from "node:assert/strict";

import {
  summarizeBoxes
} from "../../.vitepress/theme/toolbox/object-count/utils/object-count.ts";
import {
  createHistoryRecord,
  formatHistoryTime,
  saveWithRotation
} from "../../.vitepress/theme/toolbox/object-count/utils/history-service.ts";

const fileName = "零件盘.jpg";

const images = {
  image: new Blob([
    "原图"
  ], {
    type: "image/jpeg"
  }),
  thumbnail: new Blob([
    "缩略图"
  ], {
    type: "image/webp"
  }),
  imageWidth: 1280,
  imageHeight: 720
};

const part = {
  label: "零件",
  score: 93,
  left: 10,
  top: 20,
  width: 15,
  height: 25
};

const result = summarizeBoxes([
  part,
  {
    ...part,
    left: 50
  }
]);

const createdAt = new Date(2026, 0, 5, 9, 7, 3, 987).getTime();

test("同名图片首次计数生成独立记录，分别保存物体总数和分组数", () => {
  const first = createHistoryRecord(fileName, result, images, undefined, createdAt);

  const second = createHistoryRecord(fileName, result, images, undefined, createdAt);

  assert.ok(first.id);
  assert.notEqual(first.id, second.id);
  assert.equal(first.fileName, fileName);
  assert.equal(first.createdAt, createdAt);
  assert.equal(first.updatedAt, createdAt);
  assert.equal(first.revision, 1);
  assert.equal(first.count, 2);
  assert.equal(first.groupCount, 1);
  assert.deepEqual(first.result, result);
  assert.equal(first.image, images.image);
  assert.equal(first.thumbnail, images.thumbnail);
  assert.equal(first.imageWidth, images.imageWidth);
  assert.equal(first.imageHeight, images.imageHeight);
});

test("重识别为零个物体时清除旧标记和分组，保留记录标识与创建时间", () => {
  const first = createHistoryRecord(fileName, result, images, undefined, createdAt);

  const empty = summarizeBoxes([]);

  const updatedAt = createdAt + 5000;

  const next = createHistoryRecord(fileName, empty, images, first, updatedAt);

  assert.equal(next.id, first.id);
  assert.equal(next.createdAt, createdAt);
  assert.equal(next.updatedAt, updatedAt);
  assert.equal(next.revision, 2);
  assert.equal(next.count, 0);
  assert.equal(next.groupCount, 0);
  assert.deepEqual(next.result, empty);
  assert.equal(first.revision, 1);
  assert.equal(first.count, 2);
  assert.deepEqual(first.result, result);
});

test("首次识别无结果也能保存，时钟回拨时继续递增版本且更新时间不倒退", () => {
  const first = createHistoryRecord(fileName, summarizeBoxes([]), images, undefined, createdAt);

  const second = createHistoryRecord(fileName, result, images, first, createdAt + 5000);

  const third = createHistoryRecord(fileName, summarizeBoxes([
    part
  ]), images, second, createdAt + 1000);

  assert.equal(first.count, 0);
  assert.equal(first.groupCount, 0);
  assert.equal(third.id, first.id);
  assert.equal(third.createdAt, createdAt);
  assert.equal(third.updatedAt, createdAt + 5000);
  assert.equal(third.revision, 3);
  assert.equal(third.count, 1);
});

test("历史时间按本地年月日和二十四小时制显示，补齐零位并省略毫秒", () => {
  assert.equal(formatHistoryTime(createdAt), "2026-01-05 09:07:03");
  assert.equal(formatHistoryTime(new Date(2026, 11, 31, 23, 59, 59, 999).getTime()), "2026-12-31 23:59:59");
});

/**
 * 模拟重新识别后的保存操作，按顺序提供每次写入和轮换的结果，不访问真实历史。
 * @param {Error[]} failures 连续保存失败时抛出的错误，耗尽后写入成功。
 * @param {(boolean | Error)[]} removals 每次移除最旧记录时的执行结果。
 * @returns 待保存的当前版本、模拟仓库和调用顺序。
 */
function rotationCase(failures = [], removals = []) {
  const previous = createHistoryRecord(fileName, result, images, undefined, createdAt);

  const record = createHistoryRecord(fileName, result, images, previous, createdAt + 1000);

  const calls = [];

  let writes = 0;

  let deletes = 0;

  const repository = {

    /**
     * 模拟写入，并核对重试没有生成新的标识或版本。
     * @param {object} current 当前待保存的记录。
     * @returns 写入成功后完成，失败时拒绝。
     */
    async save(current) {
      calls.push("保存");
      assert.deepEqual(current, record);
      const failure = failures[writes++];

      if (failure) {
        throw failure;
      }
    },

    /**
     * 检查轮换时传递的当前记录，避免将正在更新的旧版本作为清理候选。
     * @param {object} current 需要保护的当前记录。
     * @returns 是否成功移除一条旧记录。
     */
    async removeOldest(current) {
      calls.push("轮换");
      assert.deepEqual(current, record);
      assert.equal(current.id, previous.id);
      assert.ok(deletes < removals.length, "发生预期外的历史清理");
      const outcome = removals[deletes++];

      if (outcome instanceof Error) {
        throw outcome;
      }

      return outcome;
    }
  };

  return {
    record,
    repository,
    calls
  };
}

test("空间充足时只保存一次，不移除历史并返回零", async () => {
  const {
    record, repository, calls
  } = rotationCase();

  assert.equal(await saveWithRotation(record, repository), 0);
  assert.deepEqual(calls, [
    "保存"
  ]);
});

test("连续两次超出配额时逐条轮换，逐次重试同一版本并返回实际替换数", async () => {
  const quota = new DOMException("空间不足", "QuotaExceededError");

  const {
    record, repository, calls
  } = rotationCase([
    quota,
    quota
  ], [
    true,
    true
  ]);

  assert.equal(await saveWithRotation(record, repository), 2);
  assert.deepEqual(calls, [
    "保存",
    "轮换",
    "保存",
    "轮换",
    "保存"
  ]);
});

test("非配额错误即使消息包含 QuotaExceededError 也不得移除历史", async () => {
  const failure = new Error("QuotaExceededError");

  const {
    record, repository, calls
  } = rotationCase([
    failure
  ]);

  await assert.rejects(saveWithRotation(record, repository), error => {
    return error === failure;
  });
  assert.deepEqual(calls, [
    "保存"
  ]);
});

test("只剩需要保护的当前记录时停止轮换并抛回配额错误", async () => {
  const quota = new DOMException("剩余空间仍不足", "QuotaExceededError");

  const {
    record, repository, calls
  } = rotationCase([
    quota
  ], [
    false
  ]);

  await assert.rejects(saveWithRotation(record, repository), error => {
    return error === quota;
  });
  assert.deepEqual(calls, [
    "保存",
    "轮换"
  ]);
});

test("移除旧记录失败时保留删除错误，不继续写入或轮换", async () => {
  const quota = new DOMException("空间不足", "QuotaExceededError");

  const failure = new DOMException("删除事务失败", "AbortError");

  const {
    record, repository, calls
  } = rotationCase([
    quota
  ], [
    failure
  ]);

  await assert.rejects(saveWithRotation(record, repository), error => {
    return error === failure;
  });
  assert.deepEqual(calls, [
    "保存",
    "轮换"
  ]);
});

test("轮换后重试发生其他错误时立即停止，仍能告知实际移除条数", async () => {
  const quota = new DOMException("空间不足", "QuotaExceededError");

  const failure = new DOMException("记录不能序列化", "DataCloneError");

  const {
    record, repository, calls
  } = rotationCase([
    quota,
    failure
  ], [
    true
  ]);

  const counts = [];

  await assert.rejects(saveWithRotation(record, repository, count => {
    counts.push(count);
  }), error => {
    return error === failure;
  });
  assert.deepEqual(counts, [
    1
  ]);
  assert.deepEqual(calls, [
    "保存",
    "轮换",
    "保存"
  ]);
});

test("单条图片及缩略图已超出站点总配额时直接保留旧历史", async context => {
  const quota = new DOMException("空间不足", "QuotaExceededError");

  const {
    record, repository, calls
  } = rotationCase([
    quota
  ]);

  // 仅在本次测试中模拟浏览器估算值，测试结束时由 node:test 恢复原始 getter。
  context.mock.getter(globalThis, "navigator", () => {
    return {
      storage: {
        estimate: async () => {
          return {
            quota: record.image.size + record.thumbnail.size - 1
          };
        }
      }
    };
  });

  await assert.rejects(saveWithRotation(record, repository), error => {
    return error === quota;
  });
  assert.deepEqual(calls, [
    "保存"
  ]);
});
