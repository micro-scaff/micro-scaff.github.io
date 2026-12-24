/** 验证 Markdown 草稿的本地存储和容量限制。 */
import assert from "node:assert/strict";
import {
  test
} from "node:test";

import {
  DRAFT_STORAGE_KEY,
  MAX_DRAFTS,
  MAX_DRAFT_NAME_LENGTH,
  emptyDraftState,
  loadDraftState,
  saveDraftState,
  createDraft,
  upsertDraft,
  removeDraft,
  markdownFilename
} from "../../.vitepress/theme/toolbox/markdown/utils/markdown-drafts.ts";
import {
  MAX_MARKDOWN_LENGTH
} from "../../.vitepress/theme/toolbox/markdown/utils/limits.ts";

/**
 * 用内存中的序列化数据模拟当前站点的草稿存储，每个用例相互隔离。
 * @param initial 初始数据，默认为尚未写入任何草稿的 null。
 * @returns 只允许访问草稿存储键的读写对象。
 */
function storage(initial = null) {
  let value = initial;

  return {

    /**
     * 读取当前保存的草稿字符串。
     * @param key 必须匹配草稿专用存储键。
     * @returns 上次写入的文本，未写入时返回初始值。
     */
    getItem(key) {
      assert.equal(key, DRAFT_STORAGE_KEY);

      return value;
    },

    /**
     * 覆盖当前的草稿记录。
     * @param key 必须匹配草稿专用存储键。
     * @param next 最新的序列化草稿状态。
     * @returns {void} 无返回值
     */
    setItem(key, next) {
      assert.equal(key, DRAFT_STORAGE_KEY);
      value = next;
    }
  };
}

/**
 * 在固定日期生成草稿时间，避免测试依赖真实系统时钟。
 * @param minute 相对当天 UTC 正午的分钟偏移。
 * @returns 用于校验草稿排序与更新时间的日期。
 */
const at = minute => {
  return new Date(Date.UTC(2026, 11, 4, 12, minute));
};

test("multi-file Markdown drafts survive reload and keep separate identities and contents", () => {
  const local = storage();

  const empty = loadDraftState(local);

  assert.deepEqual(empty, emptyDraftState());
  const first = createDraft({
    name: "技术学习",
    content: "# Vue\r\n\r\n```js\nconst value = \"中文 😊\";\n```\n"
  }, at(0));

  const second = createDraft({
    name: "技术学习",
    content: "# React\n记录"
  }, at(1));

  assert.notEqual(first.id, second.id, "duplicate names still represent different files");

  let state = upsertDraft(empty, first, at(0));

  state = upsertDraft(state, second, at(1));
  saveDraftState(local, state);
  const restored = loadDraftState(local);

  assert.equal(restored.activeId, second.id);
  assert.deepEqual(restored.drafts, [
    second,
    first
  ]);
  assert.deepEqual(empty, emptyDraftState(), "updates must not mutate the previous state");
});

test("editing an older draft changes only its own title/body, preserves creation time, and sorts by update time", () => {
  const first = createDraft({
    name: "旧文件.md",
    content: "旧内容"
  }, at(0));

  const second = createDraft({
    name: "其他文件",
    content: "独立内容"
  }, at(1));

  const before = upsertDraft(upsertDraft(emptyDraftState(), first, at(0)), second, at(1));

  const edited = upsertDraft(before, {
    ...first,
    name: "学习/笔记.md",
    content: "新内容\n\n"
  }, at(2));

  assert.equal(edited.activeId, first.id);
  assert.deepEqual(edited.drafts[0], {
    ...first,
    name: "学习/笔记.md",
    content: "新内容\n\n",
    updatedAt: at(2).toISOString()
  });
  assert.deepEqual(edited.drafts[1], second);
  assert.equal(before.drafts[1].content, "旧内容");
  assert.deepEqual(upsertDraft(edited, edited.drafts[0], at(3)), edited, "unchanged drafts keep previous timestamps");
  const local = storage();

  saveDraftState(local, edited);
  assert.deepEqual(loadDraftState(local), edited);
});

test("draft deletion does not remove other files and the active file falls back to the most recent remaining draft", () => {
  const first = createDraft({
    name: "A"
  }, at(0));

  const second = createDraft({
    name: "B"
  }, at(1));

  const third = createDraft({
    name: "C"
  }, at(2));

  let state = emptyDraftState();

  for (const file of [
    first,
    second,
    third
  ]) {
    state = upsertDraft(state, file, file.createdAt);
  }

  state = removeDraft(state, first.id);
  assert.equal(state.activeId, third.id);
  assert.deepEqual(state.drafts, [
    third,
    second
  ]);
  state = removeDraft(state, third.id);
  assert.equal(state.activeId, second.id);
  assert.deepEqual(state.drafts, [
    second
  ]);
  assert.deepEqual(removeDraft(state, second.id), emptyDraftState());
});

test("draft limits never evict other files or silently truncate input", () => {
  assert.throws(() => {
    return createDraft({
      name: "a".repeat(MAX_DRAFT_NAME_LENGTH + 1)
    });
  }, /文件名不能超过/);
  assert.throws(() => {
    return createDraft({
      content: "a".repeat(MAX_MARKDOWN_LENGTH + 1)
    });
  }, /正文不能超过/);
  const max = createDraft({
    name: "名".repeat(MAX_DRAFT_NAME_LENGTH),
    content: "中".repeat(MAX_MARKDOWN_LENGTH)
  });

  assert.equal(max.content.length, MAX_MARKDOWN_LENGTH);
  let limited = emptyDraftState();

  for (let index = 0; index < MAX_DRAFTS; index++) {
    const draft = createDraft({
      name: String(index)
    }, at(0));

    limited = upsertDraft(limited, draft, at(0));
  }

  assert.equal(limited.drafts.length, MAX_DRAFTS);
  assert.throws(() => {
    return upsertDraft(limited, createDraft());
  }, /最多可暂存/);
  assert.equal(limited.drafts.length, MAX_DRAFTS);
  const [
    existing
  ] = limited.drafts;

  const edited = upsertDraft(limited, {
    ...existing,
    content: "已修改"
  }, at(1));

  assert.equal(edited.drafts.length, MAX_DRAFTS);
  assert.equal(edited.drafts[0].id, existing.id);
  assert.equal(edited.drafts[0].content, "已修改");
});

test("invalid or inaccessible storage throws without erasing existing Markdown data", () => {
  const payload = "{\"drafts\":";

  const corrupt = storage(payload);

  assert.throws(() => {
    return loadDraftState(corrupt);
  }, /无法读取/);
  assert.throws(() => {
    return saveDraftState(corrupt, emptyDraftState());
  }, /无法读取/);
  assert.equal(corrupt.getItem(DRAFT_STORAGE_KEY), payload);

  const file = createDraft();

  const malformed = [
    {
      activeId: file.id,
      drafts: []
    },
    {
      activeId: null,
      drafts: [
        file,
        file
      ]
    },
    {
      activeId: null,
      drafts: [
        {
          ...file,
          updatedAt: "invalid"
        }
      ]
    },
    {
      activeId: null,
      drafts: [
        {
          ...file,
          content: null
        }
      ]
    }
  ];

  for (const state of malformed) {
    assert.throws(() => {
      return loadDraftState(storage(JSON.stringify(state)));
    });
    assert.throws(() => {
      return saveDraftState(storage(), state);
    });
  }

  assert.throws(() => {
    return loadDraftState(null);
  }, /无法读取/);
  assert.throws(() => {
    return saveDraftState(null, emptyDraftState());
  }, /无法写入/);
  assert.throws(() => {
    return loadDraftState({

      /**
       * 模拟浏览器拒绝访问本地存储。
       * @throws 读取时触发访问拒绝异常。
       * @returns {void} 无返回值
       */
      getItem() {
        throw new Error("access denied");
      }
    });
  }, /access denied/);
  const original = saveDraftState(storage(), upsertDraft(emptyDraftState(), file));

  const quota = storage(JSON.stringify(original));

  /**
   * 模拟空间不足导致本次写入失败，保留上次保存的数据。
   * @throws 写入时触发配额异常。
   * @returns {void} 无返回值
   */
  quota.setItem = () => {
    throw new Error("quota exceeded");
  };

  assert.throws(() => {
    return saveDraftState(quota, emptyDraftState());
  }, /quota exceeded/);
  assert.deepEqual(loadDraftState(quota), original);
});

test("Markdown export filenames preserve custom names, fall back to headings/date, and are safe to download", () => {
  const localDate = new Date(2026, 11, 4, 12);

  assert.equal(markdownFilename(" 自定义名称.md ", "# 正文标题", localDate), "自定义名称.md");
  assert.equal(markdownFilename("自定义.MD.md", "", localDate), "自定义.md");
  assert.equal(markdownFilename("", "## 二级标题\n\n# 一级标题 ###", localDate), "一级标题.md");
  assert.equal(markdownFilename("", "```md\n# 代码，不是标题\n```\n\n# 真正标题", localDate), "真正标题.md");
  assert.equal(markdownFilename("", "Setext 标题\n===\n", localDate), "Setext 标题.md");
  assert.equal(markdownFilename("", "正文无标题", localDate), "临时记录-2026-12-04.md");
  assert.equal(markdownFilename("CON.md", "", localDate), "_CON.md");
  assert.equal(markdownFilename("LPT1.backup.md", "", localDate), "_LPT1.backup.md");
  assert.equal(markdownFilename("..", "", localDate), "临时记录-2026-12-04.md");
  const sanitized = markdownFilename("a/b\\c:d*e?f\"g<h>i|j\u{0}\u{202E}", "", localDate);

  assert.doesNotMatch(sanitized, /[<>:"/\\|?*\u{202E}]/u);

  // Windows 文件名还禁止 U+0000 至 U+001F 的全部字符，逐个检查避免正则表达式混入控制字符。
  for (const character of sanitized) {
    assert.ok(character.codePointAt(0) >= 32);
  }

  const long = markdownFilename("😀".repeat(100), "", localDate);

  assert.ok(new TextEncoder().encode(long).length <= 255);
  assert.doesNotMatch(long, /[\uD800-\uDFFF](?![\uDC00-\uDFFF])/u);
  assert.ok(long.endsWith(".md"));
});
