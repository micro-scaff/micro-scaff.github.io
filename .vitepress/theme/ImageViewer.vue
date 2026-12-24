<script setup lang="ts">

/** 为正文图片提供模态预览、旋转缩放、键盘导航与指针拖拽。 */
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch
} from "vue";

import UiIcon from "./UiIcon.vue";

const activeUrl = ref("");

const activeAlt = ref("");

const visible = ref(false);

const scale = ref(1);

const rotation = ref(0);

const offsetX = ref(0);

const offsetY = ref(0);

const stage = ref<HTMLElement>();

const viewer = ref<HTMLElement>();

const closeButton = ref<HTMLButtonElement>();

const previewImage = ref<HTMLImageElement>();

const canDrag = ref(false);

const dragging = ref(false);

const IMAGE_SELECTOR = ".vp-doc img:not(.no-preview):not([data-no-preview])";

const MIN_SCALE = 0.2;

const MAX_SCALE = 5;

const SCALE_STEP = 0.2;

const WHEEL_SCALE_STEP = 0.08;

// 焦点、滚动锁及指针捕获只影响本次预览的事件处理，无需触发组件渲染。
const interaction: {
  previousBodyOverflow: string;
  bodyLocked: boolean;
  previousFocus?: HTMLElement;
  dragState?: {
    pointerId: number;
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
  };
  suppressClickAfterDrag: boolean;
} = {
  previousBodyOverflow: "",
  bodyLocked: false,
  suppressClickAfterDrag: false
};

/**
 * 按旋转方向和缩放比例推算可移动范围。
 * @returns 水平与竖直方向的最大偏移像素，未获取图片尺寸时均为零。
 */
function getPanBounds(): {
  maxX: number;
  maxY: number;
  } {
  if (!stage.value || !previewImage.value) {
    return {
      maxX: 0,
      maxY: 0
    };
  }

  const quarterTurns = Math.abs(Math.round(rotation.value / 90)) % 2;

  const imageWidth = quarterTurns
    ? previewImage.value.offsetHeight
    : previewImage.value.offsetWidth;

  const imageHeight = quarterTurns
    ? previewImage.value.offsetWidth
    : previewImage.value.offsetHeight;

  return {
    maxX: Math.max(0, (imageWidth * scale.value - stage.value.clientWidth) / 2),
    maxY: Math.max(0, (imageHeight * scale.value - stage.value.clientHeight) / 2)
  };
}

/**
 * 按当前容器和图片尺寸更新可拖拽状态并限制已有偏移。
 * @returns {void} 无返回值
 */
function updatePanState(): void {
  const {
    maxX, maxY
  } = getPanBounds();

  canDrag.value = maxX > 0 || maxY > 0;
  offsetX.value = Math.min(maxX, Math.max(-maxX, offsetX.value));
  offsetY.value = Math.min(maxY, Math.max(-maxY, offsetY.value));
}

/**
 * 恢复初始旋转、缩放和居中位置，等 DOM 更新后重新测量。
 * @returns {void} 无返回值
 */
function resetTransform(): void {
  scale.value = 1;
  rotation.value = 0;
  offsetX.value = 0;
  offsetY.value = 0;
  void nextTick(updatePanState);
}

/**
 * 关闭预览并释放当前指针捕获，避免拖拽状态延续到下一张图片。
 * @returns {void} 无返回值
 */
function close(): void {
  if (interaction.dragState && stage.value?.hasPointerCapture(interaction.dragState.pointerId)) {
    stage.value.releasePointerCapture(interaction.dragState.pointerId);
  }

  interaction.dragState = undefined;
  dragging.value = false;
  interaction.suppressClickAfterDrag = false;
  visible.value = false;
}

/**
 * 限制缩放范围并在渲染后更新移动边界。
 * @param value 目标缩放倍数。
 * @returns {void} 无返回值
 */
function setScale(value: number): void {
  scale.value = Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
  void nextTick(updatePanState);
}

/**
 * 旋转图片并根据新的宽高关系更新边界。
 * @param degrees 旋转角度，正数为顺时针。
 * @returns {void} 无返回值
 */
function rotate(degrees: number): void {
  rotation.value += degrees;
  void nextTick(updatePanState);
}

/**
 * 仅接收首个主按键指针，记录拖拽起点并捕获后续移动。
 * @param event 预览区域的指针按下事件。
 * @returns {void} 无返回值
 */
function startDragging(event: PointerEvent): void {
  if (event.button !== 0 || interaction.dragState) {
    return;
  }

  updatePanState();

  if (!canDrag.value || !stage.value) {
    return;
  }

  interaction.dragState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startOffsetX: offsetX.value,
    startOffsetY: offsetY.value
  };
  interaction.suppressClickAfterDrag = false;
  dragging.value = true;
  stage.value.setPointerCapture(event.pointerId);
  event.preventDefault();
}

/**
 * 按起点累计位移并限制在可移动范围内。
 * @param event 当前拖拽指针的移动事件。
 * @returns {void} 无返回值
 */
function dragImage(event: PointerEvent): void {
  if (!interaction.dragState || event.pointerId !== interaction.dragState.pointerId) {
    return;
  }

  const {
    maxX, maxY
  } = getPanBounds();

  const movedX = event.clientX - interaction.dragState.startX;

  const movedY = event.clientY - interaction.dragState.startY;

  if (Math.abs(movedX) > 3 || Math.abs(movedY) > 3) {
    interaction.suppressClickAfterDrag = true;
  }

  offsetX.value = Math.min(
      maxX,
      Math.max(-maxX, interaction.dragState.startOffsetX + movedX)
  );
  offsetY.value = Math.min(
      maxY,
      Math.max(-maxY, interaction.dragState.startOffsetY + movedY)
  );
}

/**
 * 仅结束匹配的拖拽，正常松开时保留拖动后的点击抑制状态。
 * @param event 指针松开或取消事件。
 * @param cancelled 是否由浏览器取消拖拽，默认否。
 * @returns {void} 无返回值
 */
function stopDragging(event: PointerEvent, cancelled = false): void {
  if (!interaction.dragState || event.pointerId !== interaction.dragState.pointerId) {
    return;
  }

  if (stage.value?.hasPointerCapture(event.pointerId)) {
    stage.value.releasePointerCapture(event.pointerId);
  }

  interaction.dragState = undefined;
  dragging.value = false;

  if (cancelled) {
    interaction.suppressClickAfterDrag = false;
  }
}

/**
 * 单击预览空白区域时关闭，忽略拖动结束时的合成点击。
 * @param event 预览区域点击事件。
 * @returns {void} 无返回值
 */
function handleStageClick(event: MouseEvent): void {
  if (event.target !== event.currentTarget) {
    return;
  }

  if (interaction.suppressClickAfterDrag) {
    interaction.suppressClickAfterDrag = false;

    return;
  }

  close();
}

/**
 * 使用浏览器实际加载的图片地址及替代文本打开预览。
 * @param clickedImage 用户点击的正文图片。
 * @returns {void} 无返回值
 */
function openFromImage(clickedImage: HTMLImageElement): void {
  const url = clickedImage.currentSrc || clickedImage.src;

  if (!url) {
    return;
  }

  activeUrl.value = url;
  activeAlt.value = clickedImage.alt.trim() || "预览图片";
  resetTransform();
  visible.value = true;
}

/**
 * 委托处理正文图片的普通左键点击，保留修饰键及禁用预览的默认行为。
 * @param event 文档捕获阶段的点击事件。
 * @returns {void} 无返回值
 */
function handleDocumentClick(event: MouseEvent): void {
  if (
    event.button !== 0
    || event.metaKey
    || event.ctrlKey
    || event.shiftKey
    || event.altKey
  ) {
    return;
  }

  const {
    target
  } = event;

  if (!(target instanceof HTMLImageElement) || !target.matches(IMAGE_SELECTOR)) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  openFromImage(target);
}

/**
 * 限制弹层焦点范围，并支持关闭、缩放和方向键移动。
 * @param event 窗口键盘事件。
 * @returns {void} 无返回值
 */
function handleKeydown(event: KeyboardEvent): void {
  if (!visible.value || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }

  if (event.key === "Tab") {

    // 预览是模态界面，聚焦范围限定在当前面板内，避免键盘操作落到遮罩后方。
    const controls = viewer.value?.querySelectorAll<HTMLElement>("button:not([disabled]), [tabindex='0']");

    if (!controls?.length) {
      return;
    }

    const [
      first
    ] = controls;

    const last = controls[controls.length - 1];

    const current = document.activeElement;

    if (!viewer.value?.contains(current) || current === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }

    return;
  }

  // 方向键仅在预览区域获得焦点时平移图片，其他控件保留原生键盘行为。
  const step = 40;

  switch (event.key) {
    case "Escape": {
      close();

      break;
    }
    case "+":
    case "=": {
      setScale(scale.value + SCALE_STEP);

      break;
    }
    case "-": {
      setScale(scale.value - SCALE_STEP);

      break;
    }
    case "ArrowLeft":
    case "ArrowRight":
    case "ArrowUp":
    case "ArrowDown": {
      if (event.target !== stage.value) {
        return;
      }

      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        offsetX.value += event.key === "ArrowLeft" ? step : -step;
      } else {
        offsetY.value += event.key === "ArrowUp" ? step : -step;
      }

      updatePanState();

      break;
    }
    default: {
      return;
    }
  }

  event.preventDefault();
}

/**
 * 按滚轮方向执行一次小幅缩放。
 * @param event 图片预览区域的滚轮事件。
 * @returns {void} 无返回值
 */
function handleWheel(event: WheelEvent): void {
  setScale(scale.value + (event.deltaY < 0 ? WHEEL_SCALE_STEP : -WHEEL_SCALE_STEP));
}

watch(visible, value => {
  if (value) {
    interaction.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    interaction.previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    interaction.bodyLocked = true;
    void nextTick(() => {
      if (visible.value) {
        closeButton.value?.focus({
          preventScroll: true
        });
      }
    });

    return;
  }

  if (interaction.bodyLocked) {
    document.body.style.overflow = interaction.previousBodyOverflow;
  }

  interaction.bodyLocked = false;
  interaction.previousFocus?.focus({
    preventScroll: true
  });
  interaction.previousFocus = undefined;
});

onMounted(() => {
  document.addEventListener("click", handleDocumentClick, {
    capture: true
  });
  window.addEventListener("keydown", handleKeydown);
  window.addEventListener("resize", updatePanState);
});

onBeforeUnmount(() => {
  document.removeEventListener("click", handleDocumentClick, true);
  window.removeEventListener("keydown", handleKeydown);
  window.removeEventListener("resize", updatePanState);

  if (interaction.bodyLocked) {
    document.body.style.overflow = interaction.previousBodyOverflow;
  }
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      ref="viewer"
      class="docs-image-viewer"
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      @click.self="close"
    >
      <button
        ref="closeButton"
        class="docs-image-viewer__close"
        type="button"
        title="关闭（Esc）"
        aria-label="关闭图片预览"
        @click="close"
      >
        <UiIcon
          name="close"
          :size="22"
        />
      </button>

      <div
        ref="stage"
        class="docs-image-viewer__stage"
        role="region"
        aria-label="图片预览区域，缩放后可用方向键移动"
        tabindex="0"
        @click="handleStageClick"
        @wheel.prevent="handleWheel"
        @pointermove="dragImage"
        @pointerup="stopDragging"
        @pointercancel="stopDragging($event, true)"
      >
        <img
          :key="activeUrl"
          ref="previewImage"
          class="docs-image-viewer__image"
          :class="{
            'is-draggable': canDrag,
            'is-dragging': dragging
          }"
          :src="activeUrl"
          :alt="activeAlt"
          draggable="false"
          :style="{
            transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale}) rotate(${rotation}deg)`
          }"
          @load="updatePanState"
          @pointerdown="startDragging"
        />
      </div>

      <div class="docs-image-viewer__toolbar">
        <button
          type="button"
          title="缩小（-）"
          aria-label="缩小图片"
          :disabled="scale <= MIN_SCALE"
          @click="setScale(scale - SCALE_STEP)"
        >
          <svg
            width="18"
            height="18"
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
        <span>{{ Math.round(scale * 100) }}%</span>
        <button
          type="button"
          title="放大（+）"
          aria-label="放大图片"
          :disabled="scale >= MAX_SCALE"
          @click="setScale(scale + SCALE_STEP)"
        >
          <svg
            width="18"
            height="18"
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
          type="button"
          title="向左旋转"
          aria-label="向左旋转图片"
          @click="rotate(-90)"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M3 12a9 9 0 1 1 3 6.7M3 4v8h8" />
          </svg>
        </button>
        <button
          type="button"
          title="向右旋转"
          aria-label="向右旋转图片"
          @click="rotate(90)"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M21 12a9 9 0 1 0-3 6.7M21 4v8h-8" />
          </svg>
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.docs-image-viewer {
  display: flex;
  flex-direction: column;
  align-items: center;
  position: fixed;
  z-index: 10000;

  /* 关闭按钮、画布和工具栏独立占位，低高度或窄屏下也不会覆盖图片。 */
  padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  background: rgb(12 12 24 / 94%);
  gap: 8px;
  inset: 0;
}

.docs-image-viewer__stage {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.docs-image-viewer__image {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  transition: transform 160ms ease;
  touch-action: none;
  user-select: none;
}

.docs-image-viewer__image.is-draggable {
  cursor: grab;
}

.docs-image-viewer__image.is-dragging {
  cursor: grabbing;
  transition: none;
}

.docs-image-viewer button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  border: 1px solid rgb(255 255 255 / 16%);
  background: rgb(255 255 255 / 10%);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  color: #fff;
  transition:
    background-color var(--ms-motion-fast) ease,
    border-color var(--ms-motion-fast) ease;
}

.docs-image-viewer button:hover:not(:disabled) {
  border-color: rgb(165 180 252 / 65%);
  background: rgb(165 180 252 / 20%);
}

.docs-image-viewer button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.docs-image-viewer button:focus-visible {
  outline: 2px solid #a5b4fc;
  outline-offset: 3px;
}

.docs-image-viewer__stage:focus-visible {
  outline: 2px solid #a5b4fc;
  outline-offset: -2px;
}

.docs-image-viewer__close {
  align-self: flex-end;
  border-radius: var(--ms-form-radius, 8px);
  width: var(--ms-form-height, 44px);
  height: var(--ms-form-height, 44px);
}

.docs-image-viewer__toolbar {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  padding: 10px;
  border: 1px solid rgb(255 255 255 / 16%);
  border-radius: var(--ms-radius-lg);
  box-shadow: var(--ms-shadow-dialog);
  background: #232438;
  max-width: 100%;
  font-size: var(--ms-font-caption);
  white-space: nowrap;
  color: #fff;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}

.docs-image-viewer__toolbar span {
  min-width: 48px;
  text-align: center;
}

.docs-image-viewer__toolbar button {
  padding: 0 8px;
  border-radius: var(--ms-form-radius, 8px);
  min-width: var(--ms-form-height, 44px);
  height: var(--ms-form-height, 44px);
}

@media (max-width: 640px) {
  .docs-image-viewer__toolbar {
    padding: 8px;
  }
}

@media (min-width: 960px) {
  .docs-image-viewer {
    padding: 28px 32px 32px;
    background: rgb(12 12 24 / 92%);
  }

  .docs-image-viewer__stage {
    width: calc(100% - 64px);
  }

  .docs-image-viewer__toolbar {
    padding: 10px 14px;
    border: 1px solid rgb(255 255 255 / 18%);
    border-radius: var(--ms-radius-lg);
    box-shadow: var(--ms-shadow-dialog);
    background: #232438;
    font-size: 13px;
    gap: 8px;
    font-variant-numeric: tabular-nums;
  }

  .docs-image-viewer__close {
    border: 1px solid rgb(255 255 255 / 18%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .docs-image-viewer__image,
  .docs-image-viewer button {
    transition: none;
  }
}
</style>
