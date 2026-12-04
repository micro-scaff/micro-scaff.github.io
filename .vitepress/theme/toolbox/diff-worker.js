import { compareDiff } from './diff.mjs';

self.onmessage = event => {
  try {
    const { before, after, mode } = event.data;
    self.postMessage({ ok: true, result: compareDiff(before, after, { mode }) });
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : '对比失败，请重试。' });
  }
};
