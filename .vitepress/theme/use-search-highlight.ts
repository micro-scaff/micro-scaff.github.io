/**
 * 搜索定位高亮：负责文章跳转后的匹配标记及清理，配合路由变化重新定位。
 * 定时器和异步任务需随页面生命周期释放，避免旧页面操作影响新文章。
 */
import { nextTick, onMounted, onUnmounted, watch } from 'vue';
import Mark from 'mark.js';
import { onContentUpdated, useData, useRoute, withBase } from 'vitepress';
import { normalizeSearchPath } from './search-highlight-path';
import { tokenizeDocumentation } from '../search';
import { createHighlightExpiry } from './search-highlight-expiry';

const HIGHLIGHT_CLASS = 'search-result-match';
/** Use the same compatible marker as VitePress search, scoped to the article. */
export function useSearchHighlight() {
  const route = useRoute();
  const { page } = useData();
  let pending: { pathname: string; query: string; deadline: number; expiresAt?: number } | null = null;
  let frame: number | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let activeRequest: NonNullable<typeof pending> | null = null;
  let observer: MutationObserver | undefined;
  let activeMarker: InstanceType<typeof Mark> | null = null;
  const expiry = createHighlightExpiry(() => {
    observer?.disconnect();
    activeRequest = null;
    activeMarker?.unmark({ className: HIGHLIGHT_CLASS });
    activeMarker = null;
  });

  function applyPending() {
    if (!pending) return;
    if (Date.now() > (pending.expiresAt ?? pending.deadline)) { pending = null; return; }
    const request = pending;
    const renderedPath = withBase('/' + page.value.relativePath);
    if (normalizeSearchPath(location.pathname) !== request.pathname || normalizeSearchPath(renderedPath) !== request.pathname) return;
    const root = document.querySelector('.VPDoc .vp-doc');
    if (!root) return;
    const terms = [...new Set(tokenizeDocumentation(pending.query))];
    if (!terms.length) { pending = null; return; }
    const pattern = new RegExp(terms.sort((a, b) => b.length - a.length)
      .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'giu');
    const marker = new Mark(root);
    activeMarker = marker;
    marker.markRegExp(pattern, {
      className: HIGHLIGHT_CLASS,
      exclude: ['script', 'style', 'button', '.header-anchor', '[aria-hidden="true"]'],
      done(count: number) {
        if (activeMarker !== marker || pending !== request) return;
        // Start the three seconds only after the matches are actually rendered.
        if (count) {
          pending = null;
          request.expiresAt ??= Date.now() + 3000;
          activeRequest = request;
          expiry.reset(request.expiresAt - Date.now());
          observer?.disconnect();
          observer = new MutationObserver(() => {
            if (!activeRequest || Date.now() >= activeRequest.expiresAt!) return;
            const article = document.querySelector('.VPDoc .vp-doc');
            if (article && !article.querySelector('mark.' + HIGHLIGHT_CLASS)) {
              pending = activeRequest;
              scheduleHighlight();
            }
          });
          observer.observe(document.body, { childList: true, subtree: true });
        } else {
          activeMarker = null;
          // An unmount/update hook can run before the new article text is mounted.
          retry = setTimeout(scheduleHighlight, 50);
        }
      }
    });
  }

  function scheduleHighlight() {
    if (!pending) return;
    clearTimeout(retry);
    if (frame !== undefined) cancelAnimationFrame(frame);
    // Coalesce old-node unmount and new-node mount callbacks, then wait for paint.
    void nextTick(() => {
      if (!pending) return;
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => { frame = undefined; applyPending(); });
      });
    });
  }

  function queueResult(link: HTMLAnchorElement) {
    const input = document.querySelector<HTMLInputElement>('.VPLocalSearchBox input');
    const query = input?.value.trim();
    if (!query) return;
    const target = new URL(link.href, location.href);
    if (target.origin !== location.origin) return;
    expiry.cancel();
    pending = { pathname: normalizeSearchPath(target.pathname), query, deadline: Date.now() + 15000 };
    // Same-page hash jumps do not always trigger a content update.
    scheduleHighlight();
  }

  function onClick(event: MouseEvent) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>('.VPLocalSearchBox a.result') : null;
    if (link) queueResult(link);
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.isComposing || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (!(event.target instanceof HTMLInputElement) || !event.target.closest('.VPLocalSearchBox')) return;
    const link = document.querySelector<HTMLAnchorElement>('.VPLocalSearchBox a.result.selected');
    if (link) queueResult(link);
  }

  watch(() => route.path, () => {
    if (!activeRequest || normalizeSearchPath(route.path) !== activeRequest.pathname) expiry.cancel();
    if (pending && normalizeSearchPath(route.path) !== pending.pathname) pending = null;
    scheduleHighlight();
  }, { flush: 'sync' });
  onContentUpdated(scheduleHighlight);
  onMounted(() => {
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeydown, true);
  });
  onUnmounted(() => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeydown, true);
    if (frame !== undefined) cancelAnimationFrame(frame);
    clearTimeout(retry);
    pending = null;
    expiry.cancel();
  });
}
