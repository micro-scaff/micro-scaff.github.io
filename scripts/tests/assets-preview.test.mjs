import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, after } from 'node:test';
import { createMarkdownRenderer } from 'vitepress';
import { createSourcePreviewPlugin } from '../../.vitepress/markdown/source-preview.ts';
import { defaultFile, flattenFiles } from '../../.vitepress/theme/attachment-tree.ts';
import { createDirectoryArchive } from '../../.vitepress/markdown/directory-archive.ts';
import { inflateRawSync } from 'node:zlib';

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
const archivesRoot = path.resolve('public/attachment-archives');
const existingArchives = new Set(fs.existsSync(archivesRoot) ? fs.readdirSync(archivesRoot) : []);
after(() => {
  fs.rmSync(fixture, { recursive: true, force: true });
  // 仅清理测试生成的压缩包，保留站点构建已有的下载文件。
  if (fs.existsSync(archivesRoot)) for (const name of fs.readdirSync(archivesRoot)) {
    if (!existingArchives.has(name)) fs.rmSync(path.join(archivesRoot, name));
  }
});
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

// 覆盖此前触发服务器错误的中文目录引用，并核对树内源码与默认选择。
test('中文目录引用生成嵌套文件树，默认打开直属 README', async () => {
  const directory = path.join(assets, '你好MCP');
  fs.mkdirSync(path.join(directory, '.codex'), { recursive: true });
  fs.mkdirSync(path.join(directory, 'empty'));
  fs.mkdirSync(path.join(directory, 'node_modules'));
  fs.mkdirSync(path.join(directory, '.git'));
  fs.writeFileSync(path.join(directory, 'README.md'), '# 运行说明\n');
  fs.writeFileSync(path.join(directory, 'main.ts'), 'console.log("你好");');
  fs.writeFileSync(path.join(directory, '.codex/config.toml'), 'name = "demo"');
  fs.writeFileSync(path.join(directory, 'node_modules/ignored.js'), 'ignored');
  fs.writeFileSync(path.join(directory, '.git/config'), 'ignored');
  fs.symlinkSync(path.join(assets, 'main.toml'), path.join(directory, 'linked.toml'));
  for (const href of ['./assets/你好MCP/', './assets/%E4%BD%A0%E5%A5%BDMCP/', './assets/你好MCP']) {
    const html = await render(`[demo](${href})`);
    assert.match(html, /kind="directory"/);
    const download = decodeURIComponent(html.match(/ url="([^"]*)"/)[1]);
    assert.match(download, /^\/attachment-archives\/[a-f0-9]+\.zip$/);
    assert.ok(fs.existsSync(path.resolve('public', `.${download}`)));
    const nodes = JSON.parse(decodeURIComponent(html.match(/ tree="([^"]*)"/)[1]));
    const files = flattenFiles(nodes);
    assert.equal(files.length, 3);
    assert.equal(defaultFile(nodes).path, '你好MCP/README.md');
    assert.equal(files.find(file => file.path.endsWith('main.ts')).source, 'console.log("你好");');
    assert.equal(files.find(file => file.path.endsWith('config.toml')).source, 'name = "demo"');
    assert.ok(nodes.some(node => node.path.endsWith('/empty') && node.children.length === 0));
    for (const file of files) {
      assert.match(file.markup, /--shiki-dark/);
      assert.ok(!file.path.startsWith('assets/'));
      assert.ok(!file.url.includes('%25'));
    }
  }
});

test('空目录不再报附件不存在，无 README 时选择文本文件', async () => {
  fs.mkdirSync(path.join(assets, 'empty'));
  const empty = await render('[空目录](assets/empty/)');
  const emptyNodes = JSON.parse(decodeURIComponent(empty.match(/ tree="([^"]*)"/)[1]));
  assert.deepEqual(emptyNodes, []);
  assert.equal(defaultFile(emptyNodes), undefined);
  const html = await render('[目录](assets/.agents/)');
  const nodes = JSON.parse(decodeURIComponent(html.match(/ tree="([^"]*)"/)[1]));
  assert.equal(defaultFile(nodes).path, '.agents/SKILL.md');
});

// 独立读取 ZIP 的本地文件头并解压，比只检查扩展名更能验证下载内容。
function unzipLocalEntries(buffer) {
  const entries = new Map();
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(buffer.readUInt16LE(offset + 6) & 0x800, 0x800);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLength).toString('utf8');
    const start = offset + 30 + nameLength + extraLength;
    entries.set(name, inflateRawSync(buffer.subarray(start, start + compressedSize)));
    offset = start + compressedSize;
  }
  assert.equal(buffer.readUInt32LE(offset), 0x02014b50);
  assert.equal(buffer.readUInt32LE(buffer.length - 22), 0x06054b50);
  return entries;
}

test('目录 ZIP 包含完整层级、隐藏文件、空目录和二进制内容', () => {
  const directory = path.join(assets, '下载示例');
  fs.mkdirSync(path.join(directory, '.hidden/empty'), { recursive: true });
  fs.writeFileSync(path.join(directory, '.hidden/config.txt'), '隐藏文件');
  fs.writeFileSync(path.join(directory, 'binary.bin'), Buffer.from([0, 255, 128, 42]));
  fs.symlinkSync(path.join(assets, 'main.toml'), path.join(directory, 'link.toml'));
  const url = createDirectoryArchive(directory, archivesRoot);
  const archive = fs.readFileSync(path.resolve('public', `.${url}`));
  const entries = unzipLocalEntries(archive);
  assert.ok(entries.has('下载示例/'));
  assert.ok(entries.has('下载示例/.hidden/empty/'));
  assert.equal(entries.get('下载示例/.hidden/config.txt').toString(), '隐藏文件');
  assert.deepEqual(entries.get('下载示例/binary.bin'), Buffer.from([0, 255, 128, 42]));
  assert.ok(!entries.has('下载示例/link.toml'));
  assert.equal(createDirectoryArchive(directory, archivesRoot), url);
  fs.writeFileSync(path.join(directory, 'binary.bin'), '更新');
  assert.notEqual(createDirectoryArchive(directory, archivesRoot), url);
});

test('真实目录下载包已进入构建产物并可解压', () => {
  const source = path.resolve('src/learn/assets/你好MCP');
  const url = createDirectoryArchive(source, archivesRoot);
  const published = fs.readFileSync(path.resolve('.vitepress/dist', `.${url}`));
  const entries = unzipLocalEntries(published);
  assert.deepEqual(entries.get('你好MCP/README.md'), fs.readFileSync(path.join(source, 'README.md')));
  assert.deepEqual(entries.get('你好MCP/main.ts'), fs.readFileSync(path.join(source, 'main.ts')));
});
