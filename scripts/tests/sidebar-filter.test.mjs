import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterSidebar } from '../../.vitepress/theme/sidebar-filter.ts';

const leaf = (value, title) => ({ value, title, children: [], isLink: true });
const group = (value, title, children) => ({ value, title, children, isLink: false });
const tree = [
  group('root', '', [group('engineering', '工程化', [leaf('webpack', 'Webpack 构建'), group('vite-folder', '构建工具', [leaf('vite', 'Vite')])]), leaf('vue', 'Vue 3')]),
  group('project', '项目实践', [leaf('deploy', '部署指南')]),
];

test('目录筛选保留匹配项的完整祖先链、只展开匹配分支', () => {
  const result = filterSidebar(tree, 'VITE');
  assert.deepEqual(result.visible, new Set(['root', 'engineering', 'vite-folder', 'vite']));
  assert.deepEqual(result.expanded, new Set(['root', 'engineering', 'vite-folder']));
  assert.equal(result.count, 1);
});

test('文件夹标题匹配包含其所有文档子项，可组合目录与文档名称', () => {
  const folder = filterSidebar(tree, '工程化');
  assert.deepEqual(folder.visible, new Set(['root', 'engineering', 'webpack', 'vite-folder', 'vite']));
  assert.equal(folder.count, 2);
  const combined = filterSidebar(tree, '工程化 ＷＥＢＰＡＣＫ');
  assert.deepEqual(combined.visible, new Set(['root', 'engineering', 'webpack']));
  assert.equal(combined.count, 1);
});

test('未找到文档时返回空匹配，清空后完整目录保持可用', () => {
  const empty = filterSidebar(tree, '网络安全');
  assert.equal(empty.count, 0);
  assert.equal(empty.visible.size, 0);
  assert.equal(empty.expanded.size, 0);
  assert.equal(filterSidebar(tree, ' ').count, 4);
});
