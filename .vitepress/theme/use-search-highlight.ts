import { nextTick, onMounted, onUnmounted, watch } from 'vue';
import Mark from 'mark.js';
import { onContentUpdated, useRoute } from 'vitepress';
import { tokenizeDocumentation } from '../search';
import { createHighlightExpiry } from './search-highlight-expiry';

const HIGHLIGHT_CLASS = 'search-result-match';
/** Use the same compatible marker as VitePress search, scoped to the article. */
export function useSearchHighlight() {
  const route = useRoute();
  let pending: { pathname: string; query: string; sourcePageClass: string; crossPage: boolean } | null = null;
  let frame: number | undefined;
  let activeMarker: InstanceType<typeof Mark> | null = null;
  const expiry = createHighlightExpiry(() => {
    activeMarker?.unmark({ className: HIGHLIGHT_CLASS });
    activeMarker = null;
  });

  function applyPending() {
    if (!pending || location.pathname !== pending.pathname) return;
    const root = document.querySelector('.VPDoc .vp-doc');
    if (!root || (pending.crossPage && root.className === pending.sourcePageClass)) return;
    const terms = [...new Set(tokenizeDocumentation(pending.query))];
    pending = null;
    if (!terms.length) return;
    const pattern = new RegExp(terms.sort((a, b) => b.length - a.length)
      .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'giu');
    const marker = new Mark(root);
    activeMarker = marker;
    marker.markRegExp(pattern, {
      className: HIGHLIGHT_CLASS,
      exclude: ['script', 'style', 'button', '.header-anchor', '[aria-hidden="true"]'],
      done(count: number) {
        if (activeMarker !== marker) return;
        // Start the three seconds only after the matches are actually rendered.
        if (count) expiry.reset();
        else activeMarker = null;
      }
    });
  }

  function queueResult(link: HTMLAnchorElement) {
    const input = document.querySelector<HTMLInputElement>('.VPLocalSearchBox input');
    const query = input?.value.trim();
    if (!query) return;
    const target = new URL(link.href, location.href);
    if (target.origin !== location.origin) return;
    expiry.cancel();
    pending = { pathname: target.pathname, query, sourcePageClass: document.querySelector('.VPDoc .vp-doc')?.className || '', crossPage: target.pathname !== location.pathname };
    // Same-page hash jumps do not always trigger a content update.
    if (frame !== undefined) cancelAnimationFrame(frame);
    void nextTick(() => { frame = requestAnimationFrame(applyPending); });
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

  watch(() => route.path, () => expiry.cancel(), { flush: 'sync' });
  onContentUpdated(() => { void nextTick(applyPending); });
  onMounted(() => {
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeydown, true);
  });
  onUnmounted(() => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeydown, true);
    if (frame !== undefined) cancelAnimationFrame(frame);
    pending = null;
    expiry.cancel();
  });
}
