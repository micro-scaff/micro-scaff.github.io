/** 通过可控时钟验证搜索高亮的自动清除、计时重置和离页取消。 */
import assert from "node:assert/strict";
import {
  test
} from "node:test";

import {
  createHighlightExpiry
} from "../../.vitepress/theme/search-highlight-expiry.ts";

test("搜索跳转高亮保留三秒后清除", t => {
  t.mock.timers.enable({
    apis: [
      "setTimeout"
    ]
  });
  let cleared = 0;

  const expiry = createHighlightExpiry(() => {
    cleared += 1;
  });

  expiry.reset();
  t.mock.timers.tick(2999);
  assert.equal(cleared, 0);
  t.mock.timers.tick(1);
  assert.equal(cleared, 1);
  t.mock.timers.tick(3000);
  assert.equal(cleared, 1);
});

test("连续搜索重新计时，离开页面取消旧计时器", t => {
  t.mock.timers.enable({
    apis: [
      "setTimeout"
    ]
  });
  let cleared = 0;

  const expiry = createHighlightExpiry(() => {
    cleared += 1;
  });

  expiry.reset();
  t.mock.timers.tick(2000);
  expiry.reset();
  t.mock.timers.tick(2999);
  assert.equal(cleared, 0);
  t.mock.timers.tick(1);
  assert.equal(cleared, 1);
  expiry.reset();
  expiry.cancel();
  assert.equal(cleared, 2);
  t.mock.timers.tick(3000);
  assert.equal(cleared, 2);
});

test("正文重绘补回高亮时，只保留原三秒期限的剩余时间", t => {
  t.mock.timers.enable({
    apis: [
      "setTimeout"
    ]
  });
  let cleared = 0;

  const expiry = createHighlightExpiry(() => {
    cleared += 1;
  });

  expiry.reset();
  t.mock.timers.tick(1000);
  expiry.reset(2000);
  t.mock.timers.tick(1999);
  assert.equal(cleared, 0);
  t.mock.timers.tick(1);
  assert.equal(cleared, 1);
});

test("搜索目标兼容中文路径、HTML/Markdown 规范化和目录首页", async () => {
  const {
    normalizeSearchPath
  } = await import("../../.vitepress/theme/search-highlight-path.ts");

  for (const [
    from,
    to
  ] of [
      [
        "/learn/Agent%20%E6%99%BA%E8%83%BD%E4%BD%93.html",
        "/learn/Agent 智能体.md"
      ],
      [
        "/projects/flow-talk/",
        "/projects/flow-talk/index.md"
      ],
      [
        "/learn/Webpack.html",
        "/learn/Webpack.md"
      ],
      [
        "/learn/Webpack",
        "/learn/Webpack.html"
      ]
    ]) {
    assert.equal(normalizeSearchPath(from), normalizeSearchPath(to));
  }

  assert.notEqual(normalizeSearchPath("/learn/myindex.md"), normalizeSearchPath("/learn/index.md"));
});
