/** 验证阅读记录兼容、收藏上限和恢复位置的边界条件。 */
import assert from "node:assert/strict";
import {
  test
} from "node:test";

import {
  normalizeDocumentUrl
} from "../../.vitepress/document-paths.ts";
import {
  sanitizeReadingState,
  calculateReadingProgress,
  createResumeUrl,
  consumeResumeUrl,
  restoreReadingPosition,
  RECENT_LIMIT,
  BOOKMARK_LIMIT
} from "../../.vitepress/theme/reading-model.ts";

const sample = {
  url: "/learn/Agent%20%E6%99%BA%E8%83%BD%E4%BD%93.html",
  relative: "learn/Agent 智能体.md",
  title: "Agent 智能体",
  section: "学习笔记",
  updated: null
};

const date = "2026-12-04T06:30:00.000Z";

/**
 * 在固定样本中模拟真实目录的路径匹配。
 * @param {string} path 编码或未编码的文章地址。
 * @returns {object | undefined} 当前样本，或在文章已下线时返回空值。
 */
const find = path => {
  return (normalizeDocumentUrl(path) === normalizeDocumentUrl(sample.url) ? sample : undefined);
};

test("阅读记录统一编码与非编码路径、刷新目录里的标题，并移除过期或重复项", () => {
  const record = {
    url: "/learn/Agent 智能体.html",
    title: "旧标题",
    section: "旧分类",
    visitedAt: date,
    progress: 45,
    scrollY: 790
  };

  const result = sanitizeReadingState({
    recent: [
      null,
      {
        url: "/removed.html",
        visitedAt: date
      },
      {
        url: "/tools/",
        visitedAt: date
      },
      {
        url: sample.url,
        visitedAt: "invalid"
      },
      record,
      {
        ...record,
        url: sample.url,
        scrollY: 12
      },
      {
        ...record,
        url: `https://other.example${ sample.url}`
      }
    ],
    bookmarks: [
      {
        url: record.url,
        savedAt: date
      },
      {
        url: sample.url,
        savedAt: date
      }
    ]
  }, find);

  assert.deepEqual(result.recent, [
    {
      url: sample.url,
      title: sample.title,
      section: sample.section,
      visitedAt: date,
      progress: 45,
      scrollY: 790
    }
  ]);
  assert.deepEqual(result.bookmarks, [
    {
      url: sample.url,
      title: sample.title,
      section: sample.section,
      savedAt: date
    }
  ]);
});

test("无效存储不会破坏界面，进度和阅读偏好被约束为有效值", () => {
  assert.deepEqual(sanitizeReadingState(null, find), {
    recent: [],
    bookmarks: [],
    preferences: {
      fontSize: "normal",
      lineHeight: "normal"
    }
  });
  const result = sanitizeReadingState({
    recent: [
      {
        url: sample.url,
        visitedAt: date,
        progress: 500,
        scrollY: -1
      }
    ],
    preferences: {
      fontSize: "100px",
      lineHeight: "loose"
    }
  }, find);

  assert.equal(result.recent[0].progress, 100);
  assert.equal(result.recent[0].scrollY, 0);
  assert.deepEqual(result.preferences, {
    fontSize: "normal",
    lineHeight: "loose"
  });
});

test("本地最近阅读与收藏容量有限", () => {
  const docs = Array.from({
    length: 250
  }, (_value, i) => {
    return {
      ...sample,
      url: `/learn/${ i }.html`
    };
  });

  const result = sanitizeReadingState({
    recent: docs.map(doc => {
      return {
        ...doc,
        visitedAt: date
      };
    }),
    bookmarks: docs.map(doc => {
      return {
        ...doc,
        savedAt: date
      };
    })
  }, url => {
    return docs.find(doc => {
      return doc.url === url;
    });
  });

  assert.equal(result.recent.length, RECENT_LIMIT);
  assert.equal(result.bookmarks.length, BOOKMARK_LIMIT);
});

test("阅读进度按正文与有效视窗计算，不包括页面页脚", () => {
  assert.equal(calculateReadingProgress(100, 1640, 64, 704), 0);
  assert.equal(calculateReadingProgress(-436, 1640, 64, 704), 50);
  assert.equal(calculateReadingProgress(-936, 1640, 64, 704), 100);
  assert.equal(calculateReadingProgress(-1800, 1640, 64, 704), 100);
  assert.equal(calculateReadingProgress(84, 250, 64, 704), 100);
  assert.equal(calculateReadingProgress(579, 250, 64, 704), 50);
});

test("仅明确续读链接触发位置恢复，单次标记被移除且保留其他参数", () => {
  const base = `https://example.com${ sample.url}`;

  assert.equal(createResumeUrl(sample.url), `${sample.url }?resume=1`);
  assert.equal(consumeResumeUrl(base).shouldResume, false);
  const request = consumeResumeUrl(`${base }?source=home&resume=1`);

  assert.equal(request.shouldResume, true);
  assert.equal(request.href, `${base }?source=home`);
  assert.equal(consumeResumeUrl(request.href).shouldResume, false);
  assert.equal(consumeResumeUrl(`${base }?resume=1#section`).shouldResume, false);
  assert.equal(restoreReadingPosition(789, 1900, 700), 789);
  assert.equal(restoreReadingPosition(2000, 1900, 700), 1200);
  assert.equal(restoreReadingPosition(50, 300, 700), 0);
});
