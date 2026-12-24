/** 验证开发者工具中的常用转换、正则匹配与 Markdown 渲染。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { transformJson } from '../../.vitepress/theme/toolbox/json/utils/json.ts';
import { dateFromTimestamp, dateFromText, describeDate } from '../../.vitepress/theme/toolbox/date/utils/date.ts';
import { formatDateInput } from '../../.vitepress/theme/toolbox/utils/date.ts';
import { convertColor } from '../../.vitepress/theme/toolbox/color/utils/color.ts';
import { transformEncoding } from '../../.vitepress/theme/toolbox/encoding/utils/encoding.ts';
import { MAX_TEXT_LENGTH } from '../../.vitepress/theme/toolbox/utils/text.ts';
import { matchRegex, highlightRegex, MAX_REGEX_RESULTS, MAX_REGEX_PATTERN } from '../../.vitepress/theme/toolbox/regex/utils/regex.ts';
import { renderMarkdown } from '../../.vitepress/theme/toolbox/markdown/utils/safe-markdown.ts';

test('JSON format, compress and validate handle objects, scalars and invalid input', () => {
  assert.equal(transformJson('{"a":1,"b":[true,null]}', 'format'), '{\n  "a": 1,\n  "b": [\n    true,\n    null\n  ]\n}');
  assert.equal(transformJson(' { "a" : true } ', 'compress'), '{"a":true}');
  assert.equal(transformJson('  null\n', 'validate'), '  null\n');
  assert.throws(() => transformJson('{', 'validate'));
  assert.throws(() => transformJson(' '.repeat(MAX_TEXT_LENGTH + 1), 'format'), /不能超过/);
});

test('timestamp conversion supports explicit units, fractional seconds and UTC dates', () => {
  assert.equal(dateFromTimestamp('1.234', 'seconds').getTime(), 1234);
  assert.equal(dateFromTimestamp('-1.234', 'seconds').getTime(), -1234);
  assert.equal(dateFromTimestamp('1234', 'milliseconds').getTime(), 1234);
  const leapDate = dateFromText('2024-02-29 12:34:56.789', 'utc');
  assert.equal(leapDate.toISOString(), '2024-02-29T12:34:56.789Z');
  const result = describeDate(leapDate);
  assert.equal(result.milliseconds, String(leapDate.getTime()));
  assert.equal(result.seconds, String(leapDate.getTime() / 1000));
  assert.match(result.local, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.78$/);
  assert.match(result.localOffset, /^UTC[+-]\d{2}:\d{2}$/);
  assert.equal(result.iso, '2024-02-29T12:34:56.789Z');
  assert.equal(dateFromText('2026-01-01 12:30', 'local').getHours(), 12);
  assert.throws(() => dateFromTimestamp('1234.5', 'milliseconds'), /整数/);
  assert.throws(() => dateFromTimestamp('999999999999999999', 'milliseconds'), /范围/);
  assert.throws(() => dateFromText('2025-02-29 00:00:00', 'utc'), /不存在/);
  assert.throws(() => dateFromText('2026-01-01 25:00:00', 'utc'), /不存在/);
});

test('date-time examples format the same instant in the selected local or UTC zone', () => {
  const instant = new Date('2026-12-04T13:14:15.670Z');
  assert.equal(formatDateInput(instant, 'utc'), '2026-12-04 13:14:15.67');
  assert.equal(dateFromText(formatDateInput(instant, 'utc'), 'utc').getTime(), instant.getTime());
  assert.equal(dateFromText(formatDateInput(instant, 'local'), 'local').getTime(), instant.getTime());
  assert.equal(formatDateInput(new Date('2026-12-04T13:14:15.679Z'), 'utc'), '2026-12-04 13:14:15.67');
  assert.equal(formatDateInput(new Date('2026-12-04T13:14:15.007Z'), 'utc'), '2026-12-04 13:14:15.00');
  assert.throws(() => formatDateInput(new Date(NaN), 'local'), /日期无效/);
});

test('HEX/RGB/HSL conversion supports shorthand, hue wrapping and invalid channels', () => {
  assert.deepEqual(convertColor('#F00'), { hex: '#FF0000', rgb: 'rgb(255, 0, 0)', hsl: 'hsl(0, 100%, 50%)' });
  assert.equal(convertColor('rgb(0, 255, 0)').hex, '#00FF00');
  assert.equal(convertColor('hsl(-120, 100%, 50%)').hex, '#0000FF');
  assert.equal(convertColor('hsl(360, 100%, 50%)').hex, '#FF0000');
  assert.equal(convertColor('#808080').hsl, 'hsl(0, 0%, 50.2%)');
  assert.throws(() => convertColor('rgb(256, 0, 0)'), /0–255/);
  assert.throws(() => convertColor('hsl(120, 120%, 50%)'), /0–100%/);
  assert.throws(() => convertColor('#invalid'));
});

test('URL and UTF-8 Base64 round trips preserve CJK and supplementary characters', () => {
  const input = 'Micro Scaff 中文 🙂 &/+';
  for (const mode of ['url', 'base64']) {
    const encoded = transformEncoding(input, mode, 'encode');
    assert.equal(transformEncoding(encoded, mode, 'decode'), input);
  }
  assert.equal(transformEncoding('a+b', 'url', 'decode'), 'a+b');
  assert.equal(transformEncoding('5Lit5paH', 'base64', 'decode'), '中文');
  assert.equal(transformEncoding('YQ', 'base64', 'decode'), 'a');
  assert.throws(() => transformEncoding('%not-encoded', 'url', 'decode'));
  assert.throws(() => transformEncoding('**broken**', 'base64', 'decode'));
  assert.throws(() => transformEncoding('/w==', 'base64', 'decode'), /UTF-8/);
  const large = '中'.repeat(MAX_TEXT_LENGTH);
  assert.equal(transformEncoding(transformEncoding(large, 'url', 'encode'), 'url', 'decode'), large);
});

test('regular expressions support captures, flags, bounded results and Unicode zero-length matches', () => {
  const sample = 'Vue-3 React-19';
  const result = matchRegex('(\\w+)-(\\d+)', 'g', sample);
  assert.deepEqual(result.matches.map(({ text, index, groups }) => ({ text, index, groups })), [
    { text: 'Vue-3', index: 0, groups: ['Vue', '3'] },
    { text: 'React-19', index: 6, groups: ['React', '19'] }
  ]);
  assert.equal(matchRegex('vue', 'i', 'Vue Vue').matches.length, 1);
  assert.equal(matchRegex('^', 'gm', 'a\nb').matches.length, 2);
  assert.deepEqual(matchRegex('', 'gu', '😊').matches.map(match => match.index), [0, 2]);
  const capped = matchRegex('a', 'g', 'a'.repeat(MAX_REGEX_RESULTS + 10));
  assert.equal(capped.matches.length, MAX_REGEX_RESULTS);
  assert.equal(capped.truncated, true);
  assert.throws(() => matchRegex('(', '', sample));
  assert.throws(() => matchRegex('a'.repeat(MAX_REGEX_PATTERN + 1), 'g', sample));
});

test('regex highlighting preserves source text and represents empty matches without HTML', () => {
  const text = 'Vue React Vue';
  const { matches } = matchRegex('Vue', 'g', text);
  assert.deepEqual(highlightRegex(text, matches), [
    { matched: true, empty: false, text: 'Vue' },
    { matched: false, empty: false, text: ' React ' },
    { matched: true, empty: false, text: 'Vue' }
  ]);
  const zeroParts = highlightRegex('😊', matchRegex('', 'gu', '😊').matches);
  assert.equal(zeroParts.filter(part => part.empty).length, 2);
  assert.equal(zeroParts.map(part => part.text).join(''), '😊');
});

test('Markdown preview produces safe Vue elements; HTML and external URLs stay inert', async () => {
  const markdown = '# 标题\n\n**粗体** 与 *斜体*\n\n- [x] 已完成\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n```js\nconst x = 1;\n```\n\n<script>const sample = 1;</script>\n\n[链接](https://example.com) ![图片](https://example.com/image.png)';
  const app = createSSRApp({ render: () => h('section', renderMarkdown(markdown)) });
  const html = await renderToString(app);
  assert.match(html, /<h2[^>]*>标题<\/h2>/);
  assert.match(html, /<strong>粗体<\/strong>/);
  assert.match(html, /<table>/);
  assert.match(html, /<pre><code>const x = 1;<\/code><\/pre>/);
  assert.match(html, /&lt;script&gt;const sample = 1;/);
  assert.doesNotMatch(html, /<script(?:\s|>)/i);
  assert.doesNotMatch(html, /<(?:img|a)(?:\s|>)/i);
  assert.doesNotMatch(html, /\s(?:href|src)=/i);
  assert.match(html, /tool-md-link/);
  assert.match(html, /tool-md-image/);
});
