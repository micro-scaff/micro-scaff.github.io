/** 验证首页和文档中心在混合中英文、数字和同名文档下的排序结果。 */
import assert from "node:assert/strict";
import {
  test
} from "node:test";

import {
  compareDocumentTitles
} from "../../.vitepress/document-sort.ts";

test("卡片标题按英文 A–Z 在前、中文拼音在后排序，不依赖文件名", () => {
  const titles = [
    "资深 Web 主程面试题",
    "vue",
    "前端笔试题",
    "Agent 智能体",
    "React",
    "技术方案",
    "切换",
    "@mt-kit/utils"
  ];

  const docs = titles.map((title, index) => {
    return {
      title,
      relative: `learn/${index}.md`
    };
  });

  assert.deepEqual(docs.toSorted(compareDocumentTitles).map(doc => {
    return doc.title;
  }), [
    "Agent 智能体",
    "@mt-kit/utils",
    "React",
    "vue",
    "技术方案",
    "前端笔试题",
    "切换",
    "资深 Web 主程面试题"
  ]);
});

test("标题排序支持数字序号、全角英文和大小写，同名文档有稳定顺序", () => {
  const docs = [
    {
      title: "vue10",
      relative: "learn/a.md"
    },
    {
      title: "Ｖｕｅ2",
      relative: "learn/z.md"
    },
    {
      title: "Vue2",
      relative: "learn/a.md"
    },
    {
      title: "章节10",
      relative: "learn/10.md"
    },
    {
      title: "章节2",
      relative: "learn/2.md"
    }
  ];

  assert.deepEqual(docs.toSorted(compareDocumentTitles), [
    docs[2],
    docs[1],
    docs[0],
    docs[4],
    docs[3]
  ]);
  assert.equal(compareDocumentTitles(docs[0], docs[0]), 0);
});
