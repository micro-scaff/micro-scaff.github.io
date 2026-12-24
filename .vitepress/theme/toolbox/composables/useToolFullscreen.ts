/** 统一管理工具面板的页面全屏、浏览器全屏、菜单键盘交互与卸载清理。 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch
} from "vue";
import type {
  Ref
} from "vue";

import type {
  TToolId
} from "../utils/tool-route.ts";

interface IToolFullscreen {
  panel: Ref<HTMLElement | null>;
  canFullscreen: Readonly<Ref<boolean>>;
  fullscreen: Readonly<Ref<boolean>>;
  viewportFullscreen: Ref<boolean>;
  pageFullscreen: Ref<boolean>;
  fullscreenPending: Ref<boolean>;
  fullscreenMenuOpen: Ref<boolean>;
  fullscreenMenu: Ref<HTMLElement | null>;
  fullscreenButton: Ref<HTMLButtonElement | null>;
  toggleFullscreenMenu: () => void;
  chooseFullscreen: (mode: "page" | "browser") => Promise<void>;
}

/**
 * 为同一工具箱的工作区管理全屏状态，切换工具或展示方式时退出全屏。
 * @param active 当前主工具标识。
 * @param standalone 当前是否独立展示。
 * @param onError 无法退出全屏时向面板报告错误。
 * @returns 工具面板和菜单需要绑定的状态与操作。
 */
export function useToolFullscreen(
    active: Ref<TToolId>,
    standalone: Ref<boolean>,
    onError: (message: string) => void
): IToolFullscreen {
  const canFullscreen = computed(() => {
    return [
      "json",
      "markdown",
      "diff",
      "common"
    ].includes(active.value);
  });

  const panel = ref<HTMLElement | null>(null);

  const nativeFullscreen = ref(false);

  const viewportFullscreen = ref(false);

  const pageFullscreen = ref(false);

  const fullscreenPending = ref(false);

  const fullscreenMenuOpen = ref(false);

  const fullscreenMenu = ref<HTMLElement | null>(null);

  const fullscreenButton = ref<HTMLButtonElement | null>(null);

  const fullscreen = computed(() => {
    return nativeFullscreen.value || viewportFullscreen.value || pageFullscreen.value;
  });

  let savedOverflow: {
    root: string;
    body: string;
    x: number;
    y: number;
  } | undefined;

  let mounted = false;

  /**
   * 根据浏览器原生全屏状态更新工具箱。
   * @returns {void} 无返回值
   */
  function syncFullscreen(): void {
    nativeFullscreen.value = !!panel.value && document.fullscreenElement === panel.value;
  }

  /**
   * 在现有面板上展开布局并保存滚动位置，避免重建编辑器。
   * @param mode 页面内全屏或占满视口的兼容模式。
   * @returns {void} 无返回值
   */
  function enterLayoutFullscreen(mode: "page" | "viewport"): void {
    if (!mounted || !canFullscreen.value || fullscreen.value) {
      return;
    }

    savedOverflow = {
      root: document.documentElement.style.overflow,
      body: document.body.style.overflow,
      x: window.scrollX,
      y: window.scrollY
    };
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";

    if (mode === "page") {

      // 窄屏网站导航原本会随页面滚动；页面全屏期间固定在顶部。
      document.documentElement.classList.add("ms-toolbox-page-fullscreen");
      pageFullscreen.value = true;
    } else {
      viewportFullscreen.value = true;
    }
  }

  /**
   * 恢复页面滚动设置并撤销布局样式。
   * @param restorePosition 是否在退出后恢复滚动位置，组件卸载时省略恢复。
   * @returns {void} 无返回值
   */
  function exitLayoutFullscreen(restorePosition = true): void {
    const previous = savedOverflow;

    pageFullscreen.value = false;
    viewportFullscreen.value = false;
    document.documentElement.classList.remove("ms-toolbox-page-fullscreen");

    if (previous) {
      document.documentElement.style.overflow = previous.root;
      document.body.style.overflow = previous.body;
      savedOverflow = undefined;

      // 等面板回归普通文档流后再恢复滚动位置，防止退出后跳到页面顶端。
      if (restorePosition) {
        void nextTick(() => {
          if (mounted && !fullscreen.value) {
            window.scrollTo(previous.x, previous.y);
          }
        });
      }
    }
  }

  /**
   * 关闭菜单并退出当前全屏模式。
   * @returns 浏览器退出全屏并同步状态后完成。
   */
  async function exitFullscreen(): Promise<void> {
    fullscreenMenuOpen.value = false;

    if (viewportFullscreen.value || pageFullscreen.value) {
      exitLayoutFullscreen();
    }

    if (panel.value && document.fullscreenElement === panel.value) {
      try {
        await document.exitFullscreen();
      } catch {
        if (mounted) {
          onError("无法退出全屏，请按 Esc 键退出。");
        }
      }
    }

    syncFullscreen();
  }

  /**
   * 切换全屏选项菜单，已全屏时直接退出。
   * @returns {void} 无返回值
   */
  function toggleFullscreenMenu(): void {
    if (fullscreenPending.value) {
      return;
    }

    if (fullscreen.value) {
      void exitFullscreen();

      return;
    }

    fullscreenMenuOpen.value = !fullscreenMenuOpen.value;
  }

  /**
   * 按选项进入全屏，浏览器不支持原生全屏时使用视口布局。
   * @param mode 用户选择的全屏模式。
   * @returns 模式切换完成或请求因工具切换失效后返回。
   */
  async function chooseFullscreen(mode: "page" | "browser"): Promise<void> {
    if (!panel.value || !canFullscreen.value || fullscreenPending.value || fullscreen.value) {
      return;
    }

    fullscreenMenuOpen.value = false;

    if (mode === "page") {
      enterLayoutFullscreen("page");
      void nextTick(() => {
        return fullscreenButton.value?.focus({
          preventScroll: true
        });
      });

      return;
    }

    const requestedTool = active.value;

    fullscreenPending.value = true;

    try {

      // 浏览器全屏沿用原生元素 Fullscreen API，也保留不支持该 API 时的整屏回退。
      if (document.fullscreenEnabled && typeof panel.value.requestFullscreen === "function") {
        try {
          await panel.value.requestFullscreen();
          syncFullscreen();

          if (nativeFullscreen.value && (!mounted || active.value !== requestedTool)) {
            await exitFullscreen();
          }

          if (nativeFullscreen.value) {
            return;
          }
        } catch { /* 原生全屏被拒绝时回退到铺满整个视口。 */ }
      }

      if (mounted && active.value === requestedTool) {
        enterLayoutFullscreen("viewport");
      }
    } finally {
      fullscreenPending.value = false;

      if (mounted && fullscreen.value) {
        void nextTick(() => {
          return fullscreenButton.value?.focus({
            preventScroll: true
          });
        });
      }
    }
  }

  /**
   * 点击或聚焦到外部时收起菜单。
   * @param event 指针或焦点事件。
   * @returns {void} 无返回值
   */
  function dismissFullscreenMenu(event: Event): void {
    if (fullscreenMenuOpen.value && event.target instanceof Node && !fullscreenMenu.value?.contains(event.target)) {
      fullscreenMenuOpen.value = false;
    }
  }

  /**
   * 处理菜单退出、全屏退出和视口全屏时的键盘焦点。
   * @param event 当前按键事件。
   * @returns {void} 无返回值
   */
  function onFullscreenKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented) {
      return;
    }

    if (event.key === "Escape" && fullscreenMenuOpen.value) {
      event.preventDefault();
      fullscreenMenuOpen.value = false;
      fullscreenButton.value?.focus({
        preventScroll: true
      });

      return;
    }

    // 页面全屏保留顶部导航的键盘交互；仅原生全屏的整屏回退模式需要限制 Tab 焦点。
    if ((!pageFullscreen.value && !viewportFullscreen.value) || !panel.value) {
      return;
    }

    if (event.key === "Escape") {

      // 允许已经打开的站内搜索或模态弹窗先处理自己的 Esc。
      if (document.querySelector("dialog[open], .VPLocalSearchBox, [role=\"alertdialog\"]")) {
        return;
      }

      event.preventDefault();
      void exitFullscreen();
      void nextTick(() => {
        return fullscreenButton.value?.focus({
          preventScroll: true
        });
      });
    } else if (event.key === "Tab" && viewportFullscreen.value) {
      const controls = [
        ...panel.value.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]")
      ].filter(el => {
        return el.tabIndex >= 0 && el.getClientRects().length > 0;
      });

      if (controls.length === 0) {
        return;
      }

      const [
        first
      ] = controls;

      const last = controls[controls.length - 1];

      if (!panel.value.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
  }

  onMounted(() => {
    mounted = true;
    document.addEventListener("fullscreenchange", syncFullscreen);
    document.addEventListener("keydown", onFullscreenKeydown);
    document.addEventListener("pointerdown", dismissFullscreenMenu);
    document.addEventListener("focusin", dismissFullscreenMenu);
  });
  onBeforeUnmount(() => {
    mounted = false;
    document.removeEventListener("fullscreenchange", syncFullscreen);
    document.removeEventListener("keydown", onFullscreenKeydown);
    document.removeEventListener("pointerdown", dismissFullscreenMenu);
    document.removeEventListener("focusin", dismissFullscreenMenu);
    exitLayoutFullscreen(false);

    if (panel.value && document.fullscreenElement === panel.value) {
      void document.exitFullscreen().catch(() => {

        // 面板即将卸载，浏览器可能已经自动退出全屏。
      });
    }
  });
  watch([
    active,
    standalone
  ], () => {
    fullscreenMenuOpen.value = false;

    if (fullscreen.value) {
      void exitFullscreen();
    }
  });

  return {
    panel,
    canFullscreen,
    fullscreen,
    viewportFullscreen,
    pageFullscreen,
    fullscreenPending,
    fullscreenMenuOpen,
    fullscreenMenu,
    fullscreenButton,
    toggleFullscreenMenu,
    chooseFullscreen
  };
}
