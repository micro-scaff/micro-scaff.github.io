<script setup lang="ts">

/** 在可缩放、可拖动的视口里按需渲染 Mermaid，离开页面时释放监听器并废弃旧任务。 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch
} from "vue";

import {
  useData
} from "vitepress";

import {
  enqueueDiagram
} from "./mermaid-queue.ts";

const props = defineProps<{

  /** markdown 插件传入的 URI 编码 Mermaid 源码。 */
  source: string;
}>();

const {
  isDark
} = useData();

const diagram = ref<HTMLElement>();

const viewport = ref<HTMLElement>();

const container = ref<HTMLElement>();

const errorMessage = ref("");

const rendering = ref(true);

const zoomLevel = ref(1);

const isFullscreen = ref(false);

const canFullscreen = ref(false);

const canDrag = ref(false);

const isDragging = ref(false);

const initialViewportHeight = ref<number>();

const decodedSource = computed(() => {
  return decodeURIComponent(props.source);
});

const zoomPercent = computed(() => {
  return `${Math.round(zoomLevel.value * 100)}%`;
});

const viewportStyle = computed(() => {
  if (isFullscreen.value || initialViewportHeight.value === undefined) {
    return undefined;
  }

  return {
    height: `${initialViewportHeight.value}px`
  };
});

interface IDiagramView {
  version: number;
  baseSize?: { width: number;
height: number; };
  drag?: {
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  };
  suppressClick: boolean;
  observer?: ResizeObserver;
}

// 拖拽和测量数据只供事件回调使用，每个实例单独持有，避免高频移动触发模板重绘。
const view: IDiagramView = {
  version: 0,
  suppressClick: false
};

const MIN_ZOOM = 0.5;

const MAX_ZOOM = 3;

const ZOOM_STEP = 0.25;

/**
 * 直接调整 SVG 的实际尺寸，而不是依赖兼容性不稳定的 CSS zoom。
 * 宽高变化会参与页面布局，所以放大后外层容器可以正确出现滚动条。
 * @returns {void} 无返回值。
 */
function applySvgZoom(): void {
  const svg = container.value?.querySelector<SVGSVGElement>("svg");

  if (!svg) {
    return;
  }

  if (!view.baseSize) {
    const bounds = svg.getBoundingClientRect();

    view.baseSize = {
      width: bounds.width,
      height: bounds.height
    };
  }

  svg.style.width = `${view.baseSize.width * zoomLevel.value}px`;
  svg.style.height = `${view.baseSize.height * zoomLevel.value}px`;
  svg.style.maxWidth = "none";
  void nextTick(updateDragState);
}

/**
 * 仅在图表超出视口时允许拖拽，避免影响普通滚动。
 * @returns {void} 无返回值。
 */
function updateDragState(): void {
  if (!viewport.value) {
    canDrag.value = false;

    return;
  }

  canDrag.value = viewport.value.scrollWidth > viewport.value.clientWidth
    || viewport.value.scrollHeight > viewport.value.clientHeight;
}

/**
 * 第一次成功渲染后锁定视口高度，后续缩放只改变内部 SVG。
 * @returns {void} 无返回值。
 */
function lockInitialViewportHeight(): void {
  if (!viewport.value || initialViewportHeight.value !== undefined) {
    return;
  }

  initialViewportHeight.value = viewport.value.getBoundingClientRect().height;
}

/**
 * 限制缩放范围，在视图更新后同步 SVG 实际尺寸。
 * @param value 相对初始尺寸的倍率。
 * @returns {void} 无返回值。
 */
function setZoom(value: number): void {
  zoomLevel.value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  void nextTick(applySvgZoom);
}

/**
 * 同步浏览器触发的全屏变更，包括通过 Esc 键退出。
 * @returns {void} 无返回值。
 */
function handleFullscreenChange(): void {
  isFullscreen.value = document.fullscreenElement === diagram.value;
  void nextTick(updateDragState);
}

/**
 * 按住鼠标左键拖动画布，本质上是同步移动可滚动视口。
 * @param event 触发拖拽的指针事件。
 * @returns {void} 无返回值。
 */
function startDragging(event: PointerEvent): void {
  if (view.drag || event.button !== 0 || !viewport.value || !canDrag.value) {
    return;
  }

  view.drag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    scrollLeft: viewport.value.scrollLeft,
    scrollTop: viewport.value.scrollTop
  };
  view.suppressClick = false;
  isDragging.value = true;
  viewport.value.setPointerCapture(event.pointerId);
}

/**
 * 按捕获的指针位移平移视口，超过三像素后阻止误触链接。
 * @param event 触发拖拽的指针事件。
 * @returns {void} 无返回值。
 */
function dragViewport(event: PointerEvent): void {
  if (!viewport.value || !view.drag || event.pointerId !== view.drag.pointerId) {
    return;
  }

  const offsetX = event.clientX - view.drag.startX;

  const offsetY = event.clientY - view.drag.startY;

  if (Math.abs(offsetX) > 3 || Math.abs(offsetY) > 3) {
    view.suppressClick = true;
  }

  viewport.value.scrollLeft = view.drag.scrollLeft - offsetX;
  viewport.value.scrollTop = view.drag.scrollTop - offsetY;
  event.preventDefault();
}

/**
 * 结束当前指针的拖拽并释放捕获状态。
 * @param event 触发拖拽的指针事件。
 * @param cancelled 浏览器取消事件时为 true，重置后续点击拦截。
 * @returns {void} 无返回值。
 */
function stopDragging(event: PointerEvent, cancelled = false): void {
  if (!viewport.value || !view.drag || event.pointerId !== view.drag.pointerId) {
    return;
  }

  if (viewport.value.hasPointerCapture(event.pointerId)) {
    viewport.value.releasePointerCapture(event.pointerId);
  }

  view.drag = undefined;
  isDragging.value = false;

  if (cancelled) {
    view.suppressClick = false;
  }
}

/**
 * 拦截拖动结束产生的单次点击，保留正常点按行为。
 * @param event 视口捕获到的点击事件。
 * @returns {void} 无返回值。
 */
function preventClickAfterDrag(event: MouseEvent): void {
  if (!view.suppressClick) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  view.suppressClick = false;
}

/**
 * 在支持全屏的浏览器中切换当前图表的显示模式。
 * @returns {Promise<void>} 状态更新完成后结束。
 */
async function toggleFullscreen(): Promise<void> {
  if (!diagram.value || !document.fullscreenEnabled) {
    return;
  }

  if (document.fullscreenElement === diagram.value) {
    await document.exitFullscreen();
  } else {
    await diagram.value.requestFullscreen();
  }
}

/**
 * 将渲染任务排入全局队列，异步加载、主题切换及组件卸载时只接受最新结果。
 * @returns {Promise<void>} 状态更新完成后结束。
 */
async function renderDiagram(): Promise<void> {
  const renderVersion = ++view.version;

  rendering.value = true;
  errorMessage.value = "";
  await nextTick();

  return enqueueDiagram(async id => {
    if (!container.value || renderVersion !== view.version) {
      return;
    }

    try {

      // 按需导入避免 Mermaid 在服务端渲染阶段访问浏览器 API，同时将
      // 体积较大的渲染器拆成独立 chunk。
      const {
        default: mermaid
      } = await import("mermaid");

      // 首次加载可能跨越主题切换或页面跳转，过期任务不能再操作新的容器。
      if (!container.value || renderVersion !== view.version) {
        return;
      }

      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme: isDark.value ? "dark" : "default",

        // 注入 SVG 内部，测量和最终显示时都生效。Mermaid 会给规则加上
        // 图表 ID，避免正文及阅读偏好的 p 行高覆盖标签的实际行高。
        themeCSS: "foreignObject p { margin: 0; line-height: inherit; }"
      });

      const {
        svg, bindFunctions
      } = await mermaid.render(
          id,
          decodedSource.value,
          container.value
      );

      if (!container.value || renderVersion !== view.version) {
        return;
      }

      view.baseSize = undefined;
      container.value.innerHTML = svg;
      bindFunctions?.(container.value);
      await nextTick();

      if (renderVersion === view.version) {
        applySvgZoom();
      }
    } catch (error) {
      if (renderVersion !== view.version) {
        return;
      }

      errorMessage.value = error instanceof Error
        ? error.message
        : "未知 Mermaid 渲染错误";
      container.value?.replaceChildren();
    } finally {
      if (renderVersion === view.version) {
        rendering.value = false;
        await nextTick();

        if (!errorMessage.value) {
          lockInitialViewportHeight();
        }

        await nextTick();
        updateDragState();
      }
    }
  });
}

onMounted(() => {
  canFullscreen.value = document.fullscreenEnabled;
  document.addEventListener("fullscreenchange", handleFullscreenChange);

  if (viewport.value && typeof ResizeObserver !== "undefined") {
    view.observer = new ResizeObserver(updateDragState);
    view.observer.observe(viewport.value);
  }

  void renderDiagram();
});

watch(
    [
      () => {
        return props.source;
      },
      isDark
    ],
    renderDiagram,
    {
      flush: "post"
    }
);

onBeforeUnmount(() => {
  view.version += 1;
  view.drag = undefined;
  document.removeEventListener("fullscreenchange", handleFullscreenChange);
  view.observer?.disconnect();
});
</script>

<template>
  <div
    ref="diagram"
    class="mermaid-diagram"
  >
    <div
      class="mermaid-diagram__toolbar"
      role="group"
      aria-label="图表操作"
    >
      <button
        type="button"
        class="mermaid-diagram__icon"
        :disabled="rendering || !!errorMessage || zoomLevel <= MIN_ZOOM"
        aria-label="缩小图表"
        title="缩小"
        @click="setZoom(zoomLevel - ZOOM_STEP)"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M5 12h14" />
        </svg>
      </button>
      <button
        type="button"
        class="mermaid-diagram__zoom"
        :disabled="rendering || !!errorMessage || zoomLevel === 1"
        aria-label="将图表缩放重置为 100%"
        title="重置缩放"
        @click="setZoom(1)"
      >
        {{ zoomPercent }}
      </button>
      <button
        type="button"
        class="mermaid-diagram__icon"
        :disabled="rendering || !!errorMessage || zoomLevel >= MAX_ZOOM"
        aria-label="放大图表"
        title="放大"
        @click="setZoom(zoomLevel + ZOOM_STEP)"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M5 12h14M12 5v14" />
        </svg>
      </button>
      <button
        v-if="canFullscreen"
        type="button"
        class="mermaid-diagram__fullscreen"
        :aria-label="isFullscreen ? '退出全屏观看' : '全屏观看图表'"
        @click="toggleFullscreen"
      >
        {{ isFullscreen ? "退出全屏" : "全屏" }}
      </button>
    </div>

    <div
      ref="viewport"
      class="mermaid-diagram__viewport"
      role="region"
      aria-label="Mermaid 图表，可滚动查看"
      :tabindex="canDrag ? 0 : undefined"
      :class="{
        'is-pannable': canDrag,
        'is-dragging': isDragging
      }"
      :style="viewportStyle"
      @click.capture="preventClickAfterDrag"
      @dragstart.prevent
      @pointercancel="stopDragging($event, true)"
      @pointerdown="startDragging"
      @pointermove="dragViewport"
      @pointerup="stopDragging"
    >
      <div
        v-if="rendering"
        class="mermaid-diagram__status"
        role="status"
      >
        正在渲染图表…
      </div>

      <div
        v-if="errorMessage"
        class="mermaid-diagram__error"
        role="alert"
      >
        <strong>Mermaid 图表渲染失败</strong>
        <span>{{ errorMessage }}</span>
      </div>

      <div
        ref="container"
        class="mermaid-diagram__canvas"
        :class="{ 'is-visible': !rendering && !errorMessage }"
      ></div>
    </div>
  </div>
</template>

<style scoped>
.mermaid-diagram {
  margin: 20px 0;
  border: 1px solid var(--ms-border);
  border-radius: var(--ms-radius-md);
  background: var(--ms-surface-muted);
  overflow: hidden;
}

.mermaid-diagram__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  padding: 8px;
  border-bottom: 1px solid var(--ms-border);
  background: var(--ms-surface-subtle);
  gap: 8px;
}

.mermaid-diagram__toolbar button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 10px;
  border: 1px solid var(--ms-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--ms-surface);
  min-width: var(--ms-form-compact-height, 32px);
  min-height: var(--ms-form-compact-height, 32px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-family: inherit;
  font-size: 13px;
  white-space: nowrap;
  color: var(--vp-c-text-1);
  transition:
    background-color var(--ms-motion-fast) ease,
    border-color var(--ms-motion-fast) ease;
}

.mermaid-diagram__toolbar button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.mermaid-diagram__toolbar button:hover:not(:disabled) {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.mermaid-diagram__toolbar button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.mermaid-diagram__toolbar .mermaid-diagram__icon {
  padding-inline: 0;
}

.mermaid-diagram__zoom {
  min-width: 64px;
  font-variant-numeric: tabular-nums;
}

.mermaid-diagram__fullscreen {
  margin-left: auto;
}

.mermaid-diagram__viewport {
  padding: 20px;
  box-sizing: border-box;
  overflow: auto;
}

.mermaid-diagram__viewport:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
}

.mermaid-diagram__viewport.is-pannable {
  cursor: grab;
}

.mermaid-diagram__viewport.is-dragging {
  cursor: grabbing;
  user-select: none;
}

.mermaid-diagram__viewport.is-dragging :deep(*) {
  cursor: grabbing !important;
}

.mermaid-diagram__status,
.mermaid-diagram__error {
  font-size: 14px;
  text-align: center;
  color: var(--vp-c-text-2);
}

.mermaid-diagram__error {
  display: grid;
  gap: 6px;
  color: var(--vp-c-danger-1);
  overflow-wrap: anywhere;
}

.mermaid-diagram__canvas {
  opacity: 0;
  width: fit-content;
  min-width: 100%;
  text-align: center;
  transition: opacity 0.2s ease;
}

.mermaid-diagram__canvas.is-visible {
  opacity: 1;
}

.mermaid-diagram__canvas :deep(svg) {
  max-width: 100%;
  height: auto;
}

.mermaid-diagram:fullscreen {
  display: flex;
  flex-direction: column;
  margin: 0;
  border: 0;
  border-radius: 0;
  background: var(--ms-surface);
}

.mermaid-diagram:fullscreen .mermaid-diagram__viewport {
  flex: 1;
  min-height: 0;
}

@media (max-width: 639px) {
  .mermaid-diagram__toolbar button {
    min-width: var(--ms-form-height, 44px);
    min-height: var(--ms-form-height, 44px);
  }

  .mermaid-diagram__toolbar .mermaid-diagram__zoom {
    min-width: 64px;
  }

  .mermaid-diagram__viewport {
    padding: 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mermaid-diagram__canvas,
  .mermaid-diagram__toolbar button {
    transition: none;
  }
}
</style>
