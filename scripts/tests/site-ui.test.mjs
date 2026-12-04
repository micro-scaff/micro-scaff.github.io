import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const dist = path.resolve('.vitepress/dist');
const readHtml = (...parts) => fs.readFileSync(path.join(dist, ...parts), 'utf8');
const { documents } = JSON.parse(fs.readFileSync('.vitepress/generated/documents.json', 'utf8'));

test('首页和独立功能页持久源码正确生成，保留真实分类和已有入口', () => {
  const home = readHtml('index.html');
  for (const text of ['知识分类', '工具与组件', '学习笔记', '面试资料', '项目实践', '我的阅读', '继续阅读', '我的收藏', '精选文档', '最近更新', '开发者工具箱', '搜索技术文档']) assert.ok(home.includes(text), text);
  assert.match(home, /\/document-center\//);
  assert.match(home, /\/developer-tools\//);
  const center = readHtml('document-center', 'index.html');
  assert.match(center, /全部文档/);
  assert.ok(!center.includes('class="VPSidebar"'), '独立文档中心不应显示文章侧栏');
  const toolbox = readHtml('developer-tools', 'index.html');
  for (const label of ['JSON 格式化', 'JSON / 代码对比', '日期时间', '颜色转换', '编码与 URL', '正则测试', 'Markdown 预览', '常用工具集']) assert.ok(toolbox.includes(label), label);
  assert.equal((toolbox.match(/class="toolbox-nav-card"/g) || []).length, 8, '工具箱应展示八个工具入口');
  assert.ok(fs.existsSync(path.join(dist, 'micro-scaff-mark.svg')));
});

test('真实文档路由均发布且不被新功能页混入目录', () => {
  assert.ok(documents.length > 0);
  for (const doc of documents) {
    assert.ok(!/^\/(?:document-center|developer-tools)\//.test(doc.url), doc.url);
    let output = decodeURIComponent(doc.url.replace(/^\//, ''));
    if (output.endsWith('/')) output += 'index.html';
    assert.ok(fs.existsSync(path.join(dist, output)), `缺少页面：${doc.url}`);
    assert.ok(Number.isFinite(doc.readingMinutes) && doc.readingMinutes >= 1, `缺少阅读时长：${doc.url}`);
  }
});

test('现有文章构建保留侧栏、搜索、阅读工具和章节导航', () => {
  const doc = documents.find(item => item.relative === 'learn/Webpack.md') || documents[0];
  const relative = decodeURIComponent(doc.url.replace(/^\//, ''));
  const page = readHtml(relative.endsWith('/') ? relative + 'index.html' : relative);
  for (const label of ['筛选文档目录', '搜索文档', '收藏', '专注', '排版', '页面导航']) {
    assert.ok(page.includes(label), `SSR 缺少 ${label}`);
  }
  assert.match(page, /VPSidebar/);
  assert.match(page, /ms-reading-tools/);
  if (doc.relative === 'learn/Webpack.md') {
    assert.match(page, /<font\s+[^>]+>/i, '旧文档中的 font 应作为原生 HTML 渲染');
    assert.match(page, /title="复制代码"/, '代码复制提示应使用中文');
  }
});
