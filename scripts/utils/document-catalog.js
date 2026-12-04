/**
 * 构建期文档目录生成：汇总文章元数据，供首页、文档中心和阅读辅助功能共用。
 * 生成结果属于派生数据；维护时修改采集规则与来源，避免手动编辑生成文件。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { normalizeDocumentUrl } from '../../.vitepress/document-paths.ts';
import { isVisibleDocument } from '../../.vitepress/document-visibility.ts';

const sources = new Map();
export function registerDocument(source, target) {
  if (target.endsWith('.md') && !target.split(path.sep).includes('assets')) sources.set(target, source);
}
const displayName = value => value.replace(/^\d+[._-]+/, '').replace(/\.md$/i, '');
const route = relative => '/' + relative.split('/').map(segment => encodeURIComponent(segment).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase())).join('/').replace(/(^|\/)index\.md$/i, '$1').replace(/\.md$/, '.html');
function readTitle(content, fallback) {
  const metadata = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const title = metadata.match(/^title:\s*(.+)$/m)?.[1]?.replace(/^(['"])(.*)\1$/, '$2');
  const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
  const heading = body.match(/^#\s+(.+?)\s*#*\s*$/m)?.[1];
  return (title || (heading && !/^(?:[一二三四五六七八九十]+|\d+)[、.)．]/.test(heading) ? heading : displayName(fallback))).replace(/[`*_]/g, '');
}

/** Remove non-reading material before estimating prose or extracting actual document hyperlinks. */
function stripNonReadingBlocks(content) {
  const source = content.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '');
  let fence = null;
  const lines = [];
  for (const line of source.split(/\r?\n/)) {
    // Support fenced code inside quotes and list items, including ~~~ and longer backtick fences.
    const text = line.replace(/^\s*(?:>\s*)+/, '');
    const match = text.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (match && match[1][0] === fence[0] && match[1].length >= fence.length && !match[2].trim()) fence = null;
      continue;
    }
    if (match && (match[1][0] === '~' || !match[2].includes('`'))) {
      fence = match[1];
      continue;
    }
    // Standalone, indented code blocks are omitted as well.
    if (/^(?:\t| {4})\S/.test(text) && (!lines.length || !lines.at(-1)?.trim())) continue;
    lines.push(text);
  }
  return lines.join('\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|pre)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
}

// Approximate mixed-language prose reading speed; fenced examples are deliberately excluded.
export function estimateReadingMinutes(content) {
  const text = stripNonReadingBlocks(content)
    .replace(/!\[[^\]\n]*\]\([^\n]*?\)/g, '')
    .replace(/\[([^\]\n]+)\]\([^\n]*?\)/g, '$1')
    .replace(/^\s*\[[^\]\n]+\]:[^\n]*$/gm, '')
    .replace(/https?:\/\/[^\s<>]+/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/^\s*:::[^\n]*$/gm, '');
  const hanCount = (text.match(/\p{Script=Han}/gu) || []).length;
  const alphabeticWords = (text.replace(/\p{Script=Han}/gu, ' ').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;
  return Math.max(1, Math.ceil(hanCount / 350 + alphabeticWords / 220));
}

/** Resolve hyperlinks against the generated site and retain only known, real document destinations. */
function extractRelatedUrls(content, fromUrl, documentByKey) {
  const text = stripNonReadingBlocks(content).replace(/`+[^`\n]+`+/g, '');
  const linkedDocuments = new Set();
  for (const match of text.matchAll(/(?<!!)\[[^\]\n]+\]\(\s*(?:<([^>\n]+)>|([^\s)]+))[^\n)]*\)/g)) {
    const href = match[1] || match[2];
    if (!href || href.startsWith('#')) continue;
    try {
      const url = new URL(href, `https://micro-scaff.github.io${fromUrl}`);
      if (url.origin !== 'https://micro-scaff.github.io') continue;
      const target = documentByKey.get(normalizeDocumentUrl(url.pathname));
      if (target && target !== fromUrl) linkedDocuments.add(target);
    } catch { /* not a valid document link */ }
  }
  return [...linkedDocuments];
}

/** Uses original source history, never generated-file mtimes. */
export function writeDocumentCatalog(projectRoot) {
  const root = path.join(projectRoot, 'src');
  const labels = { learn: '学习笔记', 'micro-tools': '工具与组件', projects: '项目实践', 'interview-files': '面试资料' };
  const contentsByUrl = new Map();
  const documents = [...sources].map(([target, source]) => {
    const relative = path.relative(root, target).split(path.sep).join('/');
    const content = fs.readFileSync(target, 'utf8');
    let updated = null;
    try {
      updated = execFileSync('git', ['-C', path.dirname(source), 'log', '-1', '--format=%cI', '--', path.basename(source)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
    } catch { /* Untracked sources have no verified update date. */ }
    const url = route(relative);
    contentsByUrl.set(url, content);
    return { relative, title: readTitle(content, path.basename(target)), url, section: labels[relative.split('/')[0]] || '文档', updated, readingMinutes: estimateReadingMinutes(content) };
  }).sort((a, b) => a.relative.localeCompare(b.relative, 'zh-CN'));

  const documentByKey = new Map(documents.map(doc => [normalizeDocumentUrl(doc.url), doc.url]));
  for (const doc of documents) doc.relatedUrls = extractRelatedUrls(contentsByUrl.get(doc.url), doc.url, documentByKey);

  const featuredPaths = ['learn/Agent 智能体.md', 'learn/Webpack.md', 'micro-tools/packages-agent/skills.md', 'projects/flow-talk/server/docs/部署指南.md'];
  const visibleDocuments = documents.filter(isVisibleDocument);
  const featured = featuredPaths.map(relative => visibleDocuments.find(doc => doc.relative === relative)).filter(Boolean);
  const recent = visibleDocuments.filter(doc => doc.updated).sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated) || a.relative.localeCompare(b.relative, 'zh-CN')).slice(0, 6);
  fs.mkdirSync(path.join(projectRoot, '.vitepress/generated'), { recursive: true });
  fs.writeFileSync(path.join(projectRoot, '.vitepress/generated/homepage.json'), JSON.stringify({ featured, recent }, null, 2) + '\n');
  fs.writeFileSync(path.join(projectRoot, '.vitepress/generated/documents.json'), JSON.stringify({ documents }, null, 2) + '\n');
}
