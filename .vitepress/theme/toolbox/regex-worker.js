import { matchRegex } from './regex.mjs';

self.onmessage = event => {
  const { pattern, flags, text } = event.data;
  try { self.postMessage({ ok: true, ...matchRegex(pattern, flags, text) }); }
  catch (error) { self.postMessage({ ok: false, error: error instanceof Error ? error.message : '匹配失败。' }); }
};
