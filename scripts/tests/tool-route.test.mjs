/** 验证工具箱展示模式、主标签、子标签和其他地址参数的解析及切换。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readToolRoute, readToolView, writeToolRoute } from '../../.vitepress/theme/toolbox/tool-route.ts';

test("独立展示需显式指定，未指定或未知模式均使用工具箱", () => {
  assert.equal(readToolView(""), "toolbox");
  assert.equal(readToolView("?view=toolbox"), "toolbox");
  assert.equal(readToolView("?view=unknown&tool=object-count"), "toolbox");
  assert.equal(readToolView("?tool=object-count&view=standalone"), "standalone");
});

test("独立展示切换子工具或兼容旧版链接时保留模式和锚点", () => {
  const href = "https://example.com/developer-tools/?view=standalone&tool=common&subtool=api#part";

  assert.equal(writeToolRoute(href, "api"), "/developer-tools/?view=standalone&tool=api#part");
  assert.equal(writeToolRoute(href, "encoding", "url"), "/developer-tools/?view=standalone&tool=encoding&subtool=url#part");
});

test('工具标签地址可恢复主标签和子标签，非法值回退且互不串用', () => {
  assert.deepEqual(readToolRoute('https://example.com/?tool=common&subtool=api'), { tool: 'api', subtool: null });
  assert.deepEqual(readToolRoute('https://example.com/?tool=api'), { tool: 'api', subtool: null });
  assert.deepEqual(readToolRoute('https://example.com/?tool=common&subtool=text'), { tool: 'common', subtool: 'text' });
  assert.deepEqual(readToolRoute('https://example.com/?tool=encoding&subtool=url'), { tool: 'encoding', subtool: 'url' });
  assert.deepEqual(readToolRoute('https://example.com/?tool=invalid&subtool=text'), { tool: 'json', subtool: null });
  assert.deepEqual(readToolRoute('https://example.com/?tool=common&subtool=url'), { tool: 'common', subtool: 'ip' });

  for (const tool of [
    "json",
    "diff",
    "date",
    "color",
    "encoding",
    "regex",
    "markdown",
    "common",
    "api",
    "object-count"
  ]) {
    assert.equal(readToolRoute(new URL(writeToolRoute('https://example.com/developer-tools/', tool), 'https://example.com')).tool, tool);
  }
});

test("直接打开图片物体计数或从其他工具切换时均不继承子标签", () => {
  const href = "https://example.com/developer-tools/?tool=common&subtool=text#part";

  assert.equal(writeToolRoute(href, "object-count", "text"), "/developer-tools/?tool=object-count#part");
  assert.deepEqual(readToolRoute("https://example.com/developer-tools/?tool=object-count&subtool=text"), {
    tool: "object-count",
    subtool: null
  });
});

test('切换标签保留无关参数和锚点，并移除不适用的子标签', () => {
  assert.equal(writeToolRoute('https://example.com/base/developer-tools/?q=hello&tool=common&subtool=text#part', 'markdown'), '/base/developer-tools/?q=hello&tool=markdown#part');
  assert.equal(writeToolRoute('https://example.com/?tool=common&subtool=api#section', 'api'), '/?tool=api#section');
  assert.equal(writeToolRoute('https://example.com/?tool=json&tool=date', 'encoding', 'url'), '/?tool=encoding&subtool=url');
});
