/**
 * 搜索定位高亮：负责文章跳转后的匹配标记及清理，配合路由变化重新定位。
 * 定时器和异步任务需随页面生命周期释放，避免旧页面操作影响新文章。
 */
import {
  nextTick,
  onMounted,
  onUnmounted,
  watch
} from "vue";

import Mark from "mark.js";
import {
  onContentUpdated,
  useData,
  useRoute,
  withBase
} from "vitepress";

import {
  normalizeSearchPath
} from "./search-highlight-path";
import {
  tokenizeDocumentation
} from "../search";
import {
  createHighlightExpiry
} from "./search-highlight-expiry";

const HIGHLIGHT_CLASS = "search-result-match";

interface IHighlightRequest {
  pathname: string;
  query: string;

  /** 最晚等待正文渲染的时间，单位为毫秒时间戳。 */
  deadline: number;

  /** 首次匹配后才设定可见期结束时间，重新渲染不会延长它。 */
  expiresAt?: number;
}

/**
 * 注册搜索跳转后的正文高亮及组件卸载时的清理逻辑。
 * @returns {void} 无返回值
 */
export function useSearchHighlight(): void {
  const route = useRoute();

  const {
    page
  } = useData();

  let pending: IHighlightRequest | null = null;

  let frame: number | undefined;

  let retry: ReturnType<typeof setTimeout> | undefined;

  let activeRequest: IHighlightRequest | null = null;

  let observer: MutationObserver | undefined;

  let activeMarker: InstanceType<typeof Mark> | null = null;

  const expiry = createHighlightExpiry(() => {
    observer?.disconnect();
    activeRequest = null;
    activeMarker?.unmark({
      className: HIGHLIGHT_CLASS
    });
    activeMarker = null;
  });

  /**
   * 在当前页面和目标路径一致后高亮正文，超时或空查询终止处理。
   * @returns {void} 无返回值
   */
  function applyPending(): void {
    if (!pending) {
      return;
    }

    if (Date.now() > (pending.expiresAt ?? pending.deadline)) {
      pending = null;

      return;
    }

    const request = pending;

    const renderedPath = withBase(`/${page.value.relativePath}`);

    if (normalizeSearchPath(location.pathname) !== request.pathname || normalizeSearchPath(renderedPath) !== request.pathname) {
      return;
    }

    const root = document.querySelector<HTMLElement>(".VPDoc .vp-doc");

    if (!root) {
      return;
    }

    const terms = [
      ...new Set(tokenizeDocumentation(pending.query))
    ];

    if (terms.length === 0) {
      pending = null;

      return;
    }

    // 长词优先，防止短词局部命中后遮盖完整术语。
    terms.sort((a, b) => {
      return b.length - a.length;
    });

    const pattern = new RegExp(terms.map(term => {
      return term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }).join("|"), "giu");

    const marker = new Mark(root);

    activeMarker = marker;
    marker.markRegExp(pattern, {
      className: HIGHLIGHT_CLASS,
      exclude: [
        "script",
        "style",
        "button",
        ".header-anchor",
        "[aria-hidden=\"true\"]"
      ],

      /**
       * 只有当前请求命中后才开始计时，正文节点被替换时在原截止时间内重新标记。
       * @param count 本次正则匹配的总数。
       * @returns {void} 无返回值
       */
      done(count: number): void {
        if (activeMarker !== marker || pending !== request) {
          return;
        }

        if (count) {
          pending = null;
          request.expiresAt ??= Date.now() + 3000;
          activeRequest = request;
          expiry.reset(request.expiresAt - Date.now());
          observer?.disconnect();
          observer = new MutationObserver(() => {
            if (activeRequest?.expiresAt === undefined || Date.now() >= activeRequest.expiresAt) {
              return;
            }

            const article = document.querySelector<HTMLElement>(".VPDoc .vp-doc");

            if (article && !article.querySelector(`mark.${HIGHLIGHT_CLASS}`)) {
              pending = activeRequest;
              scheduleHighlight();
            }
          });
          observer.observe(document.body, {
            childList: true,
            subtree: true
          });
        } else {
          activeMarker = null;

          // 导航钩子可能早于正文渲染，保留截止时间并稍后再尝试。
          retry = setTimeout(scheduleHighlight, 50);
        }
      }
    });
  }

  /**
   * 合并连续页面更新事件，等待主题渲染后检查待执行的高亮任务。
   * @returns {void} 无返回值
   */
  function scheduleHighlight(): void {
    if (!pending) {
      return;
    }

    clearTimeout(retry);

    if (frame !== undefined) {
      cancelAnimationFrame(frame);
    }

    // 合并卸载和挂载阶段的重复事件，等两帧后再读取正文。
    void nextTick(() => {
      if (!pending) {
        return;
      }

      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }

      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          frame = undefined;
          applyPending();
        });
      });
    });
  }

  /**
   * 读取搜索词和站内目标，为新结果启动独立的高亮请求。
   * @param link 通过鼠标或键盘确认的搜索结果链接。
   * @returns {void} 无返回值
   */
  function queueResult(link: HTMLAnchorElement): void {
    const input = document.querySelector<HTMLInputElement>(".VPLocalSearchBox input");

    const query = input?.value.trim();

    if (!query) {
      return;
    }

    const target = new URL(link.href, location.href);

    if (target.origin !== location.origin) {
      return;
    }

    expiry.cancel();
    pending = {
      pathname: normalizeSearchPath(target.pathname),
      query,
      deadline: Date.now() + 15_000
    };

    // 同页锚点跳转可能不会触发内容更新，主动安排一次检查。
    scheduleHighlight();
  }

  /**
   * 捕获普通鼠标点击，忽略新标签页等带修饰键的跳转。
   * @param event 文档捕获阶段的点击事件。
   * @returns {void} 无返回值
   */
  function onClick(event: MouseEvent): void {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }

    const link = event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>(".VPLocalSearchBox a.result") : null;

    if (link) {
      queueResult(link);
    }
  }

  /**
   * 仅处理搜索输入框中用于确认选中结果的回车。
   * @param event 文档捕获阶段的键盘事件。
   * @returns {void} 无返回值
   */
  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.isComposing || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }

    if (!(event.target instanceof HTMLInputElement) || !event.target.closest(".VPLocalSearchBox")) {
      return;
    }

    const link = document.querySelector<HTMLAnchorElement>(".VPLocalSearchBox a.result.selected");

    if (link) {
      queueResult(link);
    }
  }

  watch(() => {
    return route.path;
  }, () => {
    if (!activeRequest || normalizeSearchPath(route.path) !== activeRequest.pathname) {
      expiry.cancel();
    }

    if (pending && normalizeSearchPath(route.path) !== pending.pathname) {
      pending = null;
    }

    scheduleHighlight();
  }, {
    flush: "sync"
  });
  onContentUpdated(scheduleHighlight);
  onMounted(() => {
    document.addEventListener("click", onClick, {
      capture: true
    });
    document.addEventListener("keydown", onKeydown, {
      capture: true
    });
  });
  onUnmounted(() => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKeydown, true);

    if (frame !== undefined) {
      cancelAnimationFrame(frame);
    }

    clearTimeout(retry);
    pending = null;
    expiry.cancel();
  });
}
