<script setup lang="ts">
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

let previousBodyOverflow = "";
let bodyLocked = false;
let previousFocus: HTMLElement | undefined;
let dragState: {
  pointerId: number;
  startX: number;
  startY: number;
  startOffsetX: number;
  startOffsetY: number;
} | undefined;
let suppressClickAfterDrag = false;

function getPanBounds(): { maxX: number; maxY: number } {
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

function updatePanState(): void {
  const { maxX, maxY } = getPanBounds();

  canDrag.value = maxX > 0 || maxY > 0;
  offsetX.value = Math.min(maxX, Math.max(-maxX, offsetX.value));
  offsetY.value = Math.min(maxY, Math.max(-maxY, offsetY.value));
}

function resetTransform(): void {
  scale.value = 1;
  rotation.value = 0;
  offsetX.value = 0;
  offsetY.value = 0;
  void nextTick(updatePanState);
}

function close(): void {
  if (dragState && stage.value?.hasPointerCapture(dragState.pointerId)) {
    stage.value.releasePointerCapture(dragState.pointerId);
  }

  dragState = undefined;
  dragging.value = false;
  suppressClickAfterDrag = false;
  visible.value = false;
}

function setScale(value: number): void {
  scale.value = Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
  void nextTick(updatePanState);
}

function rotate(degrees: number): void {
  rotation.value += degrees;
  void nextTick(updatePanState);
}

function startDragging(event: PointerEvent): void {
  if (event.button !== 0) {
    return;
  }

  updatePanState();

  if (!canDrag.value || !stage.value) {
    return;
  }

  dragState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startOffsetX: offsetX.value,
    startOffsetY: offsetY.value
  };
  suppressClickAfterDrag = false;
  dragging.value = true;
  stage.value.setPointerCapture(event.pointerId);
  event.preventDefault();
}

function dragImage(event: PointerEvent): void {
  if (!dragState || event.pointerId !== dragState.pointerId) {
    return;
  }

  const { maxX, maxY } = getPanBounds();
  const movedX = event.clientX - dragState.startX;
  const movedY = event.clientY - dragState.startY;

  if (Math.abs(movedX) > 3 || Math.abs(movedY) > 3) {
    suppressClickAfterDrag = true;
  }

  offsetX.value = Math.min(
    maxX,
    Math.max(-maxX, dragState.startOffsetX + movedX)
  );
  offsetY.value = Math.min(
    maxY,
    Math.max(-maxY, dragState.startOffsetY + movedY)
  );
}

function stopDragging(event: PointerEvent, cancelled = false): void {
  if (!dragState || event.pointerId !== dragState.pointerId) {
    return;
  }

  if (stage.value?.hasPointerCapture(event.pointerId)) {
    stage.value.releasePointerCapture(event.pointerId);
  }

  dragState = undefined;
  dragging.value = false;

  if (cancelled) {
    suppressClickAfterDrag = false;
  }
}

function handleStageClick(event: MouseEvent): void {
  if (event.target !== event.currentTarget) {
    return;
  }

  if (suppressClickAfterDrag) {
    suppressClickAfterDrag = false;
    return;
  }

  close();
}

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

  const target = event.target;

  if (!(target instanceof HTMLImageElement) || !target.matches(IMAGE_SELECTOR)) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  openFromImage(target);
}

function handleKeydown(event: KeyboardEvent): void {
  if (!visible.value || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }

  if (event.key === "Tab") {
    // 预览是模态界面，聚焦范围限定在当前面板内，避免键盘操作落到遮罩后方。
    const controls = viewer.value?.querySelectorAll<HTMLElement>("button:not([disabled]), [tabindex='0']");
    if (!controls?.length) return;
    const first = controls[0];
    const last = controls[controls.length - 1];
    const current = document.activeElement;
    if (!viewer.value?.contains(current) || (event.shiftKey ? current === first : current === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
    return;
  }

  if (event.key === "Escape") {
    close();
  } else if (event.key === "+" || event.key === "=") {
    setScale(scale.value + SCALE_STEP);
  } else if (event.key === "-") {
    setScale(scale.value - SCALE_STEP);
  } else if (event.target === stage.value && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
    // 键盘也能移动放大后的图片，不要求一定通过拖拽操作。
    const step = 40;
    if (event.key === "ArrowLeft") offsetX.value += step;
    if (event.key === "ArrowRight") offsetX.value -= step;
    if (event.key === "ArrowUp") offsetY.value += step;
    if (event.key === "ArrowDown") offsetY.value -= step;
    updatePanState();
  } else {
    return;
  }

  event.preventDefault();
}

function handleWheel(event: WheelEvent): void {
  setScale(
    scale.value + (event.deltaY < 0 ? WHEEL_SCALE_STEP : -WHEEL_SCALE_STEP)
  );
}

watch(visible, value => {
  if (value) {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    bodyLocked = true;
    void nextTick(() => { if (visible.value) closeButton.value?.focus({ preventScroll: true }); });
    return;
  }

  if (bodyLocked) document.body.style.overflow = previousBodyOverflow;
  bodyLocked = false;
  previousFocus?.focus({ preventScroll: true });
  previousFocus = undefined;
});

onMounted(() => {
  document.addEventListener("click", handleDocumentClick, true);
  window.addEventListener("keydown", handleKeydown);
  window.addEventListener("resize", updatePanState);
});

onBeforeUnmount(() => {
  document.removeEventListener("click", handleDocumentClick, true);
  window.removeEventListener("keydown", handleKeydown);
  window.removeEventListener("resize", updatePanState);
  if (bodyLocked) document.body.style.overflow = previousBodyOverflow;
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
        <UiIcon name="close" :size="22" />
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
        >
      </div>

      <div class="docs-image-viewer__toolbar">
        <button
          type="button"
          title="缩小（-）"
          aria-label="缩小图片"
          :disabled="scale <= MIN_SCALE"
          @click="setScale(scale - SCALE_STEP)"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
        </button>
        <span>{{ Math.round(scale * 100) }}%</span>
        <button
          type="button"
          title="放大（+）"
          aria-label="放大图片"
          :disabled="scale >= MAX_SCALE"
          @click="setScale(scale + SCALE_STEP)"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
        </button>
        <button
          type="button"
          title="向左旋转"
          aria-label="向左旋转图片"
          @click="rotate(-90)"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 1 3 6.7M3 4v8h8" /></svg>
        </button>
        <button
          type="button"
          title="向右旋转"
          aria-label="向右旋转图片"
          @click="rotate(90)"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 0-3 6.7M21 4v8h-8" /></svg>
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.docs-image-viewer {
  position: fixed;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  inset: 0;
  /* 关闭按钮、画布和工具栏独立占位，低高度或窄屏下也不会覆盖图片。 */
  padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  background: rgb(12 12 24 / 94%);
}

.docs-image-viewer__stage {
  display: flex;
  overflow: hidden;
  align-items: center;
  justify-content: center;
  flex: 1;
  width: 100%;
  min-height: 0;
  min-width: 0;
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
  align-items: center;
  justify-content: center;
  flex: none;
  border: 1px solid rgb(255 255 255 / 16%);
  color: #fff;
  background: rgb(255 255 255 / 10%);
  cursor: pointer;
  line-height: var(--ms-form-line-height, 20px);
  transition: background-color var(--ms-motion-fast) ease, border-color var(--ms-motion-fast) ease;
}

.docs-image-viewer button:hover:not(:disabled) {
  border-color: rgb(165 180 252 / 65%);
  background: rgb(165 180 252 / 20%);
}
.docs-image-viewer button:disabled {
  cursor: not-allowed;
  opacity: .5;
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
  width: var(--ms-form-height, 44px);
  height: var(--ms-form-height, 44px);
  border-radius: var(--ms-form-radius, 8px);
}

.docs-image-viewer__toolbar {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  flex: none;
  max-width: 100%;
  gap: 8px;
  padding: 10px;
  border: 1px solid rgb(255 255 255 / 16%);
  border-radius: var(--ms-radius-lg);
  color: #fff;
  background: #232438;
  box-shadow: var(--ms-shadow-dialog);
  font-size: var(--ms-font-caption);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.docs-image-viewer__toolbar span {
  min-width: 48px;
  text-align: center;
}

.docs-image-viewer__toolbar button {
  min-width: var(--ms-form-height, 44px);
  height: var(--ms-form-height, 44px);
  padding: 0 8px;
  border-radius: var(--ms-form-radius, 8px);
}

@media (max-width: 640px) {
  .docs-image-viewer__toolbar {
    padding: 8px;
  }
}
@media (min-width: 960px) {
  .docs-image-viewer {
    background: rgb(12 12 24 / 92%);
    padding: 28px 32px 32px;
  }

  .docs-image-viewer__stage {
    width: calc(100% - 64px);
  }

  .docs-image-viewer__toolbar {
    gap: 8px;
    padding: 10px 14px;
    border: 1px solid rgb(255 255 255 / 18%);
    border-radius: var(--ms-radius-lg);
    background: #232438;
    box-shadow: var(--ms-shadow-dialog);
    font-size: 13px;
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

