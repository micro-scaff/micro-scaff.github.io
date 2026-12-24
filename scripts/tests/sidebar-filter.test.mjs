/** 验证多层侧栏按标题筛选、父项展开和空结果处理。 */
import assert from "node:assert/strict";
import {
  test
} from "node:test";

import {
  filterSidebar
} from "../../.vitepress/theme/sidebar-filter.ts";

/**
 * 构造可导航的末级文章。
 * @param {string} value 文章标识。
 * @param {string} title 展示标题。
 * @returns {object} 没有子节点的文章。
 */
const leaf = (value, title) => {
  return {
    value,
    title,
    children: [],
    isLink: true
  };
};

/**
 * 构造多级目录，供筛选后验证祖先链和展开状态。
 * @param {string} value 分类标识。
 * @param {string} title 分类名称。
 * @param {object[]} children 分类中的文章和子分类。
 * @returns {object} 目录节点。
 */
const group = (value, title, children) => {
  return {
    value,
    title,
    children,
    isLink: false
  };
};

const buildTools = group("vite-folder", "构建工具", [
  leaf("vite", "Vite")
]);

const tree = [
  group("root", "", [
    group("engineering", "工程化", [
      leaf("webpack", "Webpack 构建"),
      buildTools
    ]),
    leaf("vue", "Vue 3")
  ]),
  group("project", "项目实践", [
    leaf("deploy", "部署指南")
  ])
];

test("目录筛选保留匹配项的完整祖先链、只展开匹配分支", () => {
  const result = filterSidebar(tree, "VITE");

  assert.deepEqual(result.visible, new Set([
    "root",
    "engineering",
    "vite-folder",
    "vite"
  ]));
  assert.deepEqual(result.expanded, new Set([
    "root",
    "engineering",
    "vite-folder"
  ]));
  assert.equal(result.count, 1);
});

test("文件夹标题匹配包含其所有文档子项，可组合目录与文档名称", () => {
  const folder = filterSidebar(tree, "工程化");

  assert.deepEqual(folder.visible, new Set([
    "root",
    "engineering",
    "webpack",
    "vite-folder",
    "vite"
  ]));
  assert.equal(folder.count, 2);
  const combined = filterSidebar(tree, "工程化 ＷＥＢＰＡＣＫ");

  assert.deepEqual(combined.visible, new Set([
    "root",
    "engineering",
    "webpack"
  ]));
  assert.equal(combined.count, 1);
});

test("未找到文档时返回空匹配，清空后完整目录保持可用", () => {
  const empty = filterSidebar(tree, "网络安全");

  assert.equal(empty.count, 0);
  assert.equal(empty.visible.size, 0);
  assert.equal(empty.expanded.size, 0);
  assert.equal(filterSidebar(tree, " ").count, 4);
});
