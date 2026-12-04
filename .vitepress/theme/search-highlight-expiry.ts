const DURATION = 3000;

/** Clear/reset the timeout whenever another search result is opened. */
export function createHighlightExpiry(clear: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    reset(duration = DURATION) {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => { timer = undefined; clear(); }, Math.max(0, duration));
    },
    cancel() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      clear();
    }
  };
}

