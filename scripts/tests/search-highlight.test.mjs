import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHighlightExpiry } from '../../.vitepress/theme/search-highlight-expiry.ts';

test('搜索跳转高亮保留三秒后清除', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let cleared = 0;
  const expiry = createHighlightExpiry(() => cleared++);
  expiry.reset();
  t.mock.timers.tick(2999);
  assert.equal(cleared, 0);
  t.mock.timers.tick(1);
  assert.equal(cleared, 1);
  t.mock.timers.tick(3000);
  assert.equal(cleared, 1);
});

test('连续搜索重新计时，离开页面取消旧计时器', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let cleared = 0;
  const expiry = createHighlightExpiry(() => cleared++);
  expiry.reset();
  t.mock.timers.tick(2000);
  expiry.reset();
  t.mock.timers.tick(2999);
  assert.equal(cleared, 0);
  t.mock.timers.tick(1);
  assert.equal(cleared, 1);
  expiry.reset();
  expiry.cancel();
  assert.equal(cleared, 2);
  t.mock.timers.tick(3000);
  assert.equal(cleared, 2);
});
