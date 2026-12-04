const DURATION = 3000;

/** Clear/reset the timeout whenever another search result is opened. */
export function createHighlightExpiry(clear: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    reset() {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => { timer = undefined; clear(); }, DURATION);
    },
    cancel() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      clear();
    }
  };
}

