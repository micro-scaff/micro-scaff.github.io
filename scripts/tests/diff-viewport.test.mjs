/** 验证差异对比的虚拟列表窗口、行号和合并视图。 */
import {
  test
} from "node:test";
import assert from "node:assert/strict";

import {
  getDiffWindow,
  DIFF_ROW_HEIGHT,
  formatDiffLine,
  getDiffLineColumns,
  getUnifiedRows
} from "../../.vitepress/theme/toolbox/diff/utils/diff-viewport.ts";
import {
  compareDiff,
  MAX_DIFF_LINES
} from "../../.vitepress/theme/toolbox/diff/utils/diff.ts";

test("virtual diff rows preserve exact full scroll height and render a bounded visible window", () => {
  const total = MAX_DIFF_LINES * 2;

  const viewport = 553;

  for (const scroll of [
    0,
    1,
    200,
    1000 * DIFF_ROW_HEIGHT + 17,
    3000 * DIFF_ROW_HEIGHT,
    total * DIFF_ROW_HEIGHT - viewport
  ]) {
    const {
      start, end, before, after
    } = getDiffWindow(total, scroll, viewport);

    assert.ok(start <= Math.floor(scroll / DIFF_ROW_HEIGHT));
    assert.ok(end >= Math.ceil((scroll + viewport) / DIFF_ROW_HEIGHT));
    assert.equal(before + (end - start) * DIFF_ROW_HEIGHT + after, total * DIFF_ROW_HEIGHT);
    assert.ok(end - start <= Math.ceil(viewport / DIFF_ROW_HEIGHT) + 33);
  }
});

test("virtual diff handles small or filtered results and resized viewports without missing the final row", () => {
  assert.deepEqual(getDiffWindow(0, 100, 300), {
    start: 0,
    end: 0,
    before: 0,
    after: 0
  });
  assert.deepEqual(getDiffWindow(2, 1000, 300), {
    start: 0,
    end: 2,
    before: 0,
    after: 0
  });
  assert.equal(getDiffWindow(3000, Infinity, 200).end, 3000);
  assert.equal(getDiffWindow(3000, 2999 * DIFF_ROW_HEIGHT, 900).end, 3000);
  const middle = getDiffWindow(1000, 500 * DIFF_ROW_HEIGHT, 280);

  const wider = getDiffWindow(1000, 500 * DIFF_ROW_HEIGHT, 560);

  assert.equal(middle.start, wider.start);
  assert.equal(wider.end - middle.end, 10);
});

test("unified diff expands every changed line in order, retaining real source line numbers", () => {
  const result = compareDiff("a\nold\ncommon\nlast", "a\nnew\ncommon\ninserted\nlast");

  const rows = getUnifiedRows(result.rows);

  assert.deepEqual(rows.map(row => {
    return [
      row.kind,
      row.leftNumber,
      row.rightNumber,
      row.line.text
    ];
  }), [
    [
      "equal",
      1,
      1,
      "a"
    ],
    [
      "remove",
      2,
      undefined,
      "old"
    ],
    [
      "add",
      undefined,
      2,
      "new"
    ],
    [
      "equal",
      3,
      3,
      "common"
    ],
    [
      "add",
      undefined,
      4,
      "inserted"
    ],
    [
      "equal",
      4,
      5,
      "last"
    ]
  ]);
  assert.deepEqual(getUnifiedRows(result.rows.filter(row => {
    return row.kind !== "equal";
  })).map(row => {
    return row.line.number;
  }), [
    2,
    2,
    4
  ]);
});

test("diff width accounts for tabs and Unicode without splitting surrogate pairs", () => {
  assert.equal(getDiffLineColumns("  const a = 1;"), 14);
  assert.equal(getDiffLineColumns("\t中文😃"), 8);
  assert.equal(getDiffLineColumns(""), 0);
});

test("embedded Unicode line separators display as escapes without changing source lines or virtual row size", () => {
  const text = "first\u{2028}second\u{2029}third";

  const [
    row
  ] = compareDiff(text, "first").rows;

  assert.equal(row.left.text, text);
  assert.equal(formatDiffLine(row.left.text), "first\\u2028second\\u2029third");
  assert.equal(getDiffLineColumns(row.left.text), 28);
  assert.equal(formatDiffLine("a\rb\u{B}c\u{C}d\u{85}e"), "a\\u000db\\u000bc\\u000cd\\u0085e");
});
