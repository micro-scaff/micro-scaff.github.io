/** 验证文本统计、批处理与输入限制。 */
import {
  test
} from "node:test";
import assert from "node:assert/strict";

import {
  MAX_TEXT_LENGTH
} from "../../.vitepress/theme/toolbox/utils/text.ts";
import {
  countText,
  defaultTextRules,
  processText,
  MAX_TEXT_SEPARATOR_LENGTH
} from "../../.vitepress/theme/toolbox/common/utils/text-tools.ts";

test("text statistics count Unicode code points and logical lines", () => {
  assert.deepEqual(countText(""), {
    characters: 0,
    lines: 0
  });
  assert.deepEqual(countText("中文😀"), {
    characters: 3,
    lines: 1
  });
  assert.deepEqual(countText("a\r\nb\rc\n"), {
    characters: 7,
    lines: 4
  });
});

test("default processing preserves item ordering, whitespace, and trailing blanks", () => {
  const input = " b\na \n\na\n";

  assert.deepEqual(processText(input), {
    value: input,
    inputItems: 5,
    outputItems: 5,
    removedEmpty: 0,
    removedDuplicate: 0
  });
  const mixedLineEndings = processText("a\r\nb\rc");

  assert.equal(mixedLineEndings.value, "a\nb\nc");
  assert.equal(mixedLineEndings.inputItems, 3);
  assert.equal(processText("").outputItems, 0);
});

test("deduplication keeps first occurrences and order while remaining case sensitive", () => {
  const result = processText("b\na\nb\nB\na\n中\n中", {
    deduplicate: true
  });

  assert.deepEqual(result, {
    value: "b\na\nB\n中",
    inputItems: 7,
    outputItems: 4,
    removedEmpty: 0,
    removedDuplicate: 3
  });
});

test("trim and empty removal are independent and preserve non-empty whitespace unless requested", () => {
  const source = " apple \n \t\n\nbanana\n";

  assert.equal(processText(source, {
    trim: true
  }).value, "apple\n\n\nbanana\n");
  assert.equal(processText(source, {
    removeEmpty: true
  }).value, " apple \nbanana");
  const blank = processText("\n \t\n", {
    removeEmpty: true
  });

  assert.deepEqual(blank, {
    value: "",
    inputItems: 3,
    outputItems: 0,
    removedEmpty: 3,
    removedDuplicate: 0
  });
});

test("combined rules apply trim, empties, case, deduplication, sorting and joining in order", () => {
  const result = processText(" File10 ,file2,FILE2,,file1, ", {
    splitBy: ",",
    joinBy: "|",
    trim: true,
    removeEmpty: true,
    letterCase: "lower",
    deduplicate: true,
    sort: "asc"
  });

  assert.deepEqual(result, {
    value: "file1|file2|file10",
    inputItems: 6,
    outputItems: 3,
    removedEmpty: 2,
    removedDuplicate: 1
  });
  assert.equal(processText("a\nA\nb", {
    letterCase: "upper",
    deduplicate: true,
    sort: "desc"
  }).value, "B\nA");
});

test("custom separators are literal, independent, and can include multiple characters", () => {
  assert.equal(processText("a.*b.*c", {
    splitBy: ".*",
    joinBy: ", "
  }).value, "a, b, c");
  assert.equal(processText("a\tb\tc", {
    splitBy: "\t",
    joinBy: "，"
  }).value, "a，b，c");
  assert.equal(processText("a  b ", {
    splitBy: " ",
    joinBy: "\n"
  }).value, "a\n\nb\n");
});

test("large inputs and expanded outputs are rejected without silently truncating", () => {
  assert.equal(processText("x".repeat(MAX_TEXT_LENGTH)).value.length, MAX_TEXT_LENGTH);
  assert.throws(() => {
    return processText("x".repeat(MAX_TEXT_LENGTH + 1));
  }, /输入内容不能超过/);
  assert.throws(() => {
    return processText("\n".repeat(MAX_TEXT_LENGTH), {
      joinBy: ", "
    });
  }, /处理结果不能超过/);
  assert.throws(() => {
    return processText("abc", {
      splitBy: ""
    });
  }, /请输入输入分隔符/);
  assert.throws(() => {
    return processText("abc", {
      joinBy: "x".repeat(MAX_TEXT_SEPARATOR_LENGTH + 1)
    });
  }, /输出分隔符最多支持/);
  assert.throws(() => {
    return processText("abc", {
      sort: "invalid"
    });
  }, /排序方式/);
  assert.throws(() => {
    return processText("abc", {
      letterCase: "invalid"
    });
  }, /大小写转换方式/);
  const rules = defaultTextRules();

  rules.deduplicate = true;
  assert.equal(defaultTextRules().deduplicate, false);
});
