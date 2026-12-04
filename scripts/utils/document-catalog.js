import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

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

/** Uses original source history, never generated-file mtimes. */
export function writeDocumentCatalog(projectRoot) {
  const root = path.join(projectRoot, 'src');
  const labels = { learn: '学习笔记', 'micro-tools': '工具与组件', projects: '项目实践', 'interview-files': '面试资料' };
  const documents = [...sources].map(([target, source]) => {
    const relative = path.relative(root, target).split(path.sep).join('/');
    const content = fs.readFileSync(target, 'utf8');
    let updated = null;
    try {
      updated = execFileSync('git', ['-C', path.dirname(source), 'log', '-1', '--format=%cI', '--', path.basename(source)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
    } catch { /* Untracked sources have no verified update date. */ }
    return { relative, title: readTitle(content, path.basename(target)), url: route(relative), section: labels[relative.split('/')[0]] || '文档', updated };
  }).sort((a, b) => a.relative.localeCompare(b.relative, 'zh-CN'));

  const featuredPaths = ['learn/Agent 智能体.md', 'learn/Webpack.md', 'micro-tools/packages-agent/skills.md', 'projects/flow-talk/server/docs/部署指南.md'];
  const featured = featuredPaths.map(relative => documents.find(doc => doc.relative === relative)).filter(Boolean);
  const recent = documents.filter(doc => doc.updated).sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated) || a.relative.localeCompare(b.relative, 'zh-CN')).slice(0, 6);
  fs.mkdirSync(path.join(projectRoot, '.vitepress/generated'), { recursive: true });
  fs.writeFileSync(path.join(projectRoot, '.vitepress/generated/homepage.json'), JSON.stringify({ featured, recent }, null, 2) + '\n');
  fs.writeFileSync(path.join(projectRoot, '.vitepress/generated/documents.json'), JSON.stringify({ documents }, null, 2) + '\n');
}
