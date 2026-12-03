import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, after } from 'node:test';
import { createMarkdownRenderer } from 'vitepress';
import { createSourcePreviewPlugin } from '../../.vitepress/markdown/source-preview.ts';

// 临时资料只写入生成目录；不会修改 packages 中的原始文档或附件。
const root = path.resolve('src');
const fixture = fs.mkdtempSync(path.join(root, 'preview-test-'));
const assets = path.join(fixture, 'assets');
fs.mkdirSync(path.join(assets, '.agents'), { recursive: true });
fs.mkdirSync(path.join(fixture, 'docs'));
const samples = {
  '.agents/SKILL.md': '# 示例\n<div>{{ source }}</div>\n',
  'main.toml': 'name = "main"\n',
  'data.json': '{"name":"示例"}',
  'config.yaml': 'name: example',
  'example.ts': 'const answer: number = 42;',
  'readme.txt': 'plain text\n',
  'image.png': 'image fixture',
  'guide.pdf': '%PDF-1.4',
  'voice.mp3': 'audio fixture',
  'movie.mp4': 'video fixture',
  'archive.zip': 'binary fixture'
};
for (const [name, value] of Object.entries(samples)) fs.writeFileSync(path.join(assets, name), value);
after(() => fs.rmSync(fixture, { recursive: true, force: true }));
const plugin = await createSourcePreviewPlugin();
const markdown = await createMarkdownRenderer(root, { config: md => md.use(plugin) });
const render = (value, file = 'index.md') => markdown.renderAsync(value, {
  path: path.join(fixture, file), relativePath: path.relative(root, path.join(fixture, file))
});

test('源码包含原始内容并提供双主题高亮', async () => {
  for (const name of Object.keys(samples).slice(0, 6)) {
    const html = await render(`[附件](assets/${name})`);
    assert.match(html, /kind="text"/);
    assert.equal(decodeURIComponent(html.match(/ source="([^"]*)"/)[1]), samples[name]);
    assert.match(decodeURIComponent(html.match(/ markup="([^"]*)"/)[1]), /--shiki-dark/);
    assert.equal(decodeURIComponent(html.match(/ path="([^"]*)"/)[1]), name);
  }
});

test('图片、PDF、音视频及未知格式进入对应预览', async () => {
  for (const [name, kind] of [['image.png', 'image'], ['guide.pdf', 'pdf'], ['voice.mp3', 'audio'], ['movie.mp4', 'video'], ['archive.zip', 'file']]) {
    const html = await render(`[附件](./assets/${name})`);
    assert.ok(html.includes(`kind="${kind}"`));
    assert.ok(decodeURIComponent(html.match(/ url="([^"]*)"/)[1]).endsWith(`/assets/${name}`));
  }
});

test('支持上级目录、绝对路径、查询和锚点', async () => {
  for (const href of ['../assets/main.toml', `/${path.basename(fixture)}/assets/main.toml`, '../assets/main.toml?v=1#L2']) {
    assert.match(await render(`[附件](${href})`, 'docs/page.md'), /<SourcePreview /);
  }
  const html = await render('[PDF](assets/guide.pdf?v=1#page=2)');
  assert.ok(decodeURIComponent(html.match(/ url="([^"]*)"/)[1]).endsWith('guide.pdf?v=1#page=2'));
});

test('图片语法只生成一个弹层，避免触发现有图片预览', async () => {
  for (const value of ['![说明](assets/image.png)', '[![说明](assets/image.png)](assets/image.png)']) {
    const html = await render(value);
    assert.equal((html.match(/<SourcePreview /g) ?? []).length, 1);
    assert.match(html, /data-no-preview/);
  }
});

test('普通文档、外部链接、代码示例保留原有行为', async () => {
  const html = await render('[文档](guide.md) [外部](https://example.com/assets/main.toml)\n\n`[示例](assets/missing.md)`\n\n```md\n[示例](assets/missing.md)\n```');
  assert.ok(!html.includes('<SourcePreview '));
  assert.match(html, /guide.html/);
  assert.match(html, /https:\/\/example.com\/assets\/main.toml/);
});

test('缺失附件及越界路径在构建阶段明确报错', async () => {
  await assert.rejects(render('[缺失](assets/missing.txt)'), /附件不存在/);
  await assert.rejects(render('[越界](../../assets/outside.txt)'), /附件路径超出/);
});

test('现有附件与发布附件逐字节一致', () => {
  const relative = 'learn/assets/.agents/skills/manage-git/SKILL.md';
  assert.deepEqual(fs.readFileSync(path.join(root, relative)), fs.readFileSync(path.join('public/attachments', relative)));
  assert.deepEqual(fs.readFileSync(path.join(root, relative)), fs.readFileSync(path.join('.vitepress/dist/attachments', relative)));
});
