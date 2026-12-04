/**
 * 安全 Markdown 预览：将解析结果转为受控 Vue 节点，原始 HTML 只作为文本展示。
 * 外链和图片不主动加载，避免临时笔记预览意外请求第三方资源。
 */
import { h } from 'vue';
import { marked } from 'marked';
import { MAX_MARKDOWN_LENGTH } from './utilities.mjs';

/** Render a constrained set of semantic Vue nodes. Raw HTML and URLs are text,
 * never attributes that fetch resources or navigate, and never v-html. */
export function renderMarkdown(markdown) {
  if (markdown.length > MAX_MARKDOWN_LENGTH) return [h('p', { class: 'tool-markdown-error' }, '内容超过预览限制。')];
  try { return renderTokens(marked.lexer(markdown, { gfm: true, breaks: false })); }
  catch { return [h('p', { class: 'tool-markdown-error' }, 'Markdown 内容无法预览，请检查嵌套格式。')]; }
}
function renderTokens(tokens, depth = 0) {
  if (depth > 50) return ['（内容嵌套层级过多）'];
  const children = token => token.tokens?.length ? renderTokens(token.tokens, depth + 1) : (token.text || '');
  const cell = (tag, data) => h(tag, { style: { textAlign: ['left', 'center', 'right'].includes(data.align) ? data.align : undefined } }, children(data));
  return tokens.map(token => {
    switch (token.type) {
      case 'space': return null;
      case 'heading': return h(`h${Math.min(6, token.depth + 1)}`, { class: 'tool-md-heading', 'data-depth': token.depth }, children(token));
      case 'paragraph': return h('p', children(token));
      case 'text': case 'escape': return children(token);
      case 'strong': return h('strong', children(token));
      case 'em': return h('em', children(token));
      case 'del': return h('del', children(token));
      case 'codespan': return h('code', token.text);
      case 'code': return h('pre', [h('code', token.text)]);
      case 'br': return h('br');
      case 'hr': return h('hr');
      case 'blockquote': return h('blockquote', renderTokens(token.tokens, depth + 1));
      case 'list': return h(token.ordered ? 'ol' : 'ul', token.ordered ? { start: token.start } : {}, token.items.map(item => h('li', [
        item.task ? h('span', { class: 'tool-md-task', role: 'img', 'aria-label': item.checked ? '已完成' : '未完成' }, item.checked ? '☑ ' : '☐ ') : null,
        ...renderTokens(item.tokens, depth + 1)
      ])));
      case 'table': return h('div', { class: 'tool-md-table' }, [h('table', [
        h('thead', [h('tr', token.header.map(data => cell('th', data)))]),
        h('tbody', token.rows.map(row => h('tr', row.map(data => cell('td', data)))))
      ])]);
      // Never set href, src, innerHTML or any event attributes from content.
      case 'link': return h('span', { class: 'tool-md-link', title: token.href }, children(token));
      case 'image': return h('span', { class: 'tool-md-image', title: token.href }, `[图片：${token.text || '无替代文字'}]`);
      case 'html': return h(token.block ? 'pre' : 'code', { class: 'tool-md-raw' }, token.text || token.raw);
      default: return token.text || token.raw || '';
    }
  });
}
