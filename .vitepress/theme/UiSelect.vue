<script setup lang="ts" generic="T extends string | number">

/** 为表单提供可键盘操作的选择菜单，并在视口或全屏状态变化时保持定位。 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  useId,
  watch
} from "vue";

interface IOption<V> {
  value: V;
  label: string;
  disabled?: boolean;
}
const props = withDefaults(defineProps<{
  modelValue: T;
  options: readonly IOption<T>[];
  label: string;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
}>(), {
  id: "",
  disabled: false,
  placeholder: "请选择"
});

const emit = defineEmits<{
  "update:modelValue": [value: T];
  change: [value: T];
}>();

// 触发器始终留在原表单中；选项通过 Teleport 避开滚动面板的 overflow 裁剪。
// 原生全屏的元素处于浏览器 top layer，必须把菜单传送到该元素内部。
const uid = useId();

const triggerId = computed(() => {
  return props.id || `ms-select-${uid}`;
});

const listId = computed(() => {
  return `${triggerId.value}-options`;
});

const trigger = ref<HTMLButtonElement | null>(null);

const popup = ref<HTMLElement | null>(null);

const portalTarget = shallowRef<Element | string>("body");

const open = ref(false);

const highlighted = ref(-1);

const selectedIndex = computed(() => {
  return props.options.findIndex(option => {
    return option.value === props.modelValue;
  });
});

const selectedLabel = computed(() => {
  return props.options[selectedIndex.value]?.label ?? props.placeholder;
});

/**
 * 为每个选项生成当前实例内唯一的无障碍标识。
 * @param index 选项在列表中的下标。
 * @returns 关联列表和高亮选项的 DOM 标识。
 */
const optionId = (index: number): string => {
  return `${listId.value}-${index}`;
};

const activeDescendant = computed(() => {
  return (open.value && highlighted.value >= 0 ? optionId(highlighted.value) : undefined);
});

const MENU_GAP = 8;

const VIEWPORT_MARGIN = 8;

const MAX_MENU_HEIGHT = 360;

const MIN_MENU_WIDTH = 160;

const popupStyle = ref<Record<string, string>>({
  visibility: "hidden"
});

// 菜单关闭时需要取消定位任务、移除原来视口的监听，并清空本次输入缓冲。
const menuSession: {
  frame: number;
  resizeObserver?: ResizeObserver;
  activeViewport: VisualViewport | null;
  typeahead: string;
  lastTypedAt: number;
} = {
  frame: 0,
  activeViewport: null,
  typeahead: "",
  lastTypedAt: 0
};

/**
 * 判断选项下标是否有效且允许操作。
 * @param index 待检查的选项下标。
 * @returns 仅在选项存在且未禁用时返回真。
 */
function enabled(index: number): boolean {
  return index >= 0 && index < props.options.length && !props.options[index].disabled;
}

/**
 * 从头查找首个可选项。
 * @returns 可用下标，全部禁用时返回负一。
 */
function firstEnabled(): number {
  return props.options.findIndex(option => {
    return !option.disabled;
  });
}

/**
 * 从末尾查找最后一个可选项。
 * @returns 可用下标，全部禁用时返回负一。
 */
function lastEnabled(): number {
  for (let index = props.options.length - 1; index >= 0; index--) {
    if (enabled(index)) {
      return index;
    }
  }

  return -1;
}

/**
 * 尽量少地滚动选项容器，使当前高亮项完整可见。
 * @returns {void} 无返回值
 */
function scrollHighlightedIntoView(): void {
  const menu = popup.value;

  if (!menu || highlighted.value < 0) {
    return;
  }

  const option = menu.querySelector<HTMLElement>(`[data-option-index="${CSS.escape(String(highlighted.value))}"]`);

  if (!option) {
    return;
  }

  const menuRect = menu.getBoundingClientRect();

  const optionRect = option.getBoundingClientRect();

  if (optionRect.top < menuRect.top + 6) {
    menu.scrollTop -= menuRect.top + 6 - optionRect.top;
  } else if (optionRect.bottom > menuRect.bottom - 6) {
    menu.scrollTop += optionRect.bottom - menuRect.bottom + 6;
  }
}

/**
 * 更新高亮项但不提交表单值，无效选项取消高亮。
 * @param index 希望高亮的选项下标。
 * @param ensureVisible 是否同步滚动到可见区域，默认为是。
 * @returns {void} 无返回值
 */
function highlight(index: number, ensureVisible = true): void {
  highlighted.value = enabled(index) ? index : -1;

  if (ensureVisible) {
    void nextTick(scrollHighlightedIntoView);
  }
}

/**
 * 沿指定方向寻找下一个可用项，在边界停止。
 * @param delta 向下为一，向上为负一。
 * @returns {void} 无返回值
 */
function moveHighlight(delta: number): void {
  let index = highlighted.value;

  if (index < 0) {
    highlight(delta > 0 ? firstEnabled() : lastEnabled());

    return;
  }

  for (index += delta; index >= 0 && index < props.options.length; index += delta) {
    if (enabled(index)) {
      highlight(index);

      return;
    }
  }
}

/**
 * 检查触发器是否仍在文档中且未被滚动祖先完全裁剪。
 * @param element 当前触发器元素。
 * @param rect 触发器的视口矩形。
 * @returns 触发器仍可作为菜单定位锚点时返回真。
 */
function anchorVisible(element: HTMLElement, rect: DOMRect): boolean {
  if (!element.isConnected || rect.width <= 0 || rect.height <= 0) {
    return false;
  }

  for (let ancestor = element.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);

    if (!(/auto|scroll|hidden|clip/).test(`${style.overflowX} ${style.overflowY}`)) {
      continue;
    }

    const bounds = ancestor.getBoundingClientRect();

    if ((/auto|scroll|hidden|clip/).test(style.overflowX) && (rect.right <= bounds.left || rect.left >= bounds.right)) {
      return false;
    }

    if ((/auto|scroll|hidden|clip/).test(style.overflowY) && (rect.bottom <= bounds.top || rect.top >= bounds.bottom)) {
      return false;
    }
  }

  return true;
}

/**
 * 根据可见视口和可用空间确定菜单方向、宽度及最大高度。
 * @returns {void} 无返回值
 */
function positionPopup(): void {
  if (!open.value || !trigger.value) {
    return;
  }

  const element = trigger.value;

  const rect = element.getBoundingClientRect();

  if (!anchorVisible(element, rect)) {
    closePopup();

    return;
  }

  const viewport = window.visualViewport;

  const leftEdge = viewport?.offsetLeft ?? 0;

  const topEdge = viewport?.offsetTop ?? 0;

  const rightEdge = leftEdge + (viewport?.width ?? document.documentElement.clientWidth);

  const bottomEdge = topEdge + (viewport?.height ?? window.innerHeight);

  const panel = element.closest(".toolbox-panel.is-page-fullscreen");

  const panelTop = panel?.getBoundingClientRect().top ?? topEdge;

  const safeTop = Math.max(topEdge, panelTop) + VIEWPORT_MARGIN;

  const safeBottom = bottomEdge - VIEWPORT_MARGIN;

  if (rect.bottom <= safeTop || rect.top >= safeBottom || rect.right <= leftEdge || rect.left >= rightEdge) {
    closePopup();

    return;
  }

  const width = Math.min(Math.max(rect.width, MIN_MENU_WIDTH), Math.max(0, rightEdge - leftEdge - VIEWPORT_MARGIN * 2));

  const left = Math.min(Math.max(rect.left, leftEdge + VIEWPORT_MARGIN), rightEdge - VIEWPORT_MARGIN - width);

  const below = Math.max(0, safeBottom - rect.bottom - MENU_GAP);

  const above = Math.max(0, rect.top - MENU_GAP - safeTop);

  const estimated = Math.max(1, props.options.length) * 44 + 14;

  const contentHeight = popup.value ? popup.value.scrollHeight + 2 : estimated;

  const desiredHeight = Math.min(contentHeight, MAX_MENU_HEIGHT);

  const placeAbove = below < desiredHeight && above > below;

  const available = Math.min(MAX_MENU_HEIGHT, placeAbove ? above : below);

  if (width <= 0 || available <= 0) {
    closePopup();

    return;
  }

  popupStyle.value = {
    left: `${left}px`,
    width: `${width}px`,
    top: `${placeAbove ? rect.top - MENU_GAP : rect.bottom + MENU_GAP}px`,
    transform: placeAbove ? "translateY(-100%)" : "none",
    maxHeight: `${available}px`,
    visibility: popup.value ? "visible" : "hidden"
  };
}

/**
 * 合并滚动和缩放触发的定位任务，忽略菜单内部滚动。
 * @param event 可选的视口变化事件，供排除内部滚动使用。
 * @returns {void} 无返回值
 */
function schedulePosition(event?: Event): void {

  // 菜单自己的滚动不改变锚点，无需重复执行定位。
  if (event?.target instanceof Node && popup.value?.contains(event.target)) {
    return;
  }

  if (menuSession.frame || !open.value) {
    return;
  }

  menuSession.frame = window.requestAnimationFrame(() => {
    menuSession.frame = 0;
    positionPopup();
  });
}

/**
 * 通过完整事件路径判断点击或焦点是否在触发器及传送菜单中。
 * @param event 指针或聚焦事件。
 * @returns 事件来自当前选择组件时返回真。
 */
function isInside(event: Event): boolean {
  const path = event.composedPath();

  return !!(trigger.value && path.includes(trigger.value)) || !!(popup.value && path.includes(popup.value));
}

/**
 * 指针或焦点移到组件外部时关闭菜单，保留新的焦点位置。
 * @param event 文档捕获阶段的事件。
 * @returns {void} 无返回值
 */
function onOutside(event: Event): void {
  if (!isInside(event)) {
    closePopup();
  }
}

/**
 * 全屏容器切换时关闭菜单，避免浮层残留在旧容器。
 * @returns {void} 无返回值
 */
function onFullscreenChange(): void {
  closePopup();
}

/**
 * 菜单展开期间监听外部操作、视口变化与触发器尺寸。
 * @returns {void} 无返回值
 */
function attachListeners(): void {
  document.addEventListener("pointerdown", onOutside, {
    capture: true
  });
  document.addEventListener("focusin", onOutside, {
    capture: true
  });
  document.addEventListener("fullscreenchange", onFullscreenChange);
  window.addEventListener("resize", schedulePosition);
  window.addEventListener("scroll", schedulePosition, {
    capture: true
  });
  menuSession.activeViewport = window.visualViewport;
  menuSession.activeViewport?.addEventListener("resize", schedulePosition);
  menuSession.activeViewport?.addEventListener("scroll", schedulePosition);

  if (typeof ResizeObserver !== "undefined" && trigger.value) {
    menuSession.resizeObserver = new ResizeObserver(() => {
      return schedulePosition();
    });
    menuSession.resizeObserver.observe(trigger.value);
  }
}

/**
 * 释放展开期间的监听和观察器，取消尚未执行的定位任务。
 * @returns {void} 无返回值
 */
function detachListeners(): void {
  document.removeEventListener("pointerdown", onOutside, true);
  document.removeEventListener("focusin", onOutside, true);
  document.removeEventListener("fullscreenchange", onFullscreenChange);
  window.removeEventListener("resize", schedulePosition);
  window.removeEventListener("scroll", schedulePosition, true);
  menuSession.activeViewport?.removeEventListener("resize", schedulePosition);
  menuSession.activeViewport?.removeEventListener("scroll", schedulePosition);
  menuSession.activeViewport = null;
  menuSession.resizeObserver?.disconnect();
  menuSession.resizeObserver = undefined;

  if (menuSession.frame) {
    window.cancelAnimationFrame(menuSession.frame);
  }

  menuSession.frame = 0;
}

/**
 * 选择正确的传送容器，初始化高亮项并在菜单渲染后重新定位。
 * @param initial 初始高亮下标，省略时优先使用当前选中项。
 * @returns {void} 无返回值
 */
function openPopup(initial?: number): void {
  if (open.value || props.disabled) {
    return;
  }

  // 某些浏览器鼠标点击按钮并不会自动获得焦点，显式聚焦以便立即使用键盘操作。
  trigger.value?.focus({
    preventScroll: true
  });
  highlighted.value = initial ?? (enabled(selectedIndex.value) ? selectedIndex.value : firstEnabled());
  portalTarget.value = document.fullscreenElement || "body";
  popupStyle.value = {
    visibility: "hidden"
  };
  open.value = true;
  positionPopup();

  if (!open.value) {
    return;
  }

  attachListeners();
  void nextTick(() => {
    if (!open.value) {
      return;
    }

    positionPopup();
    void nextTick(scrollHighlightedIntoView);
  });
}

/**
 * 关闭菜单，清理定位任务和键入查找状态。
 * @param restoreFocus 是否将焦点交还触发按钮，默认否。
 * @returns {void} 无返回值
 */
function closePopup(restoreFocus = false): void {
  if (!open.value) {
    return;
  }

  open.value = false;
  highlighted.value = -1;
  menuSession.typeahead = "";
  menuSession.lastTypedAt = 0;
  detachListeners();

  if (restoreFocus) {
    trigger.value?.focus({
      preventScroll: true
    });
  }
}

/**
 * 按当前展开状态打开或关闭菜单。
 * @returns {void} 无返回值
 */
function togglePopup(): void {
  if (open.value) {
    closePopup();
  } else {
    openPopup();
  }
}

/**
 * 确认可用选项，仅在值变化时触发更新与变更事件。
 * @param index 用户确认的选项下标。
 * @returns {void} 无返回值
 */
function selectOption(index: number): void {
  if (!enabled(index) || props.disabled) {
    return;
  }

  const {
    value
  } = props.options[index];

  closePopup(true);

  // 键盘浏览仅改变高亮；只有用户最终确认不同的值才提交一次 change。
  if (value !== props.modelValue) {
    emit("update:modelValue", value);
    emit("change", value);
  }
}

/**
 * 按输入前缀定位可用选项，连续输入同一字符时轮换匹配项。
 * @param key 当前键入的字符。
 * @returns {void} 无返回值
 */
function searchByTyping(key: string): void {
  const now = Date.now();

  const char = key.toLocaleLowerCase();

  if (now - menuSession.lastTypedAt > 600) {
    menuSession.typeahead = "";
  }

  menuSession.lastTypedAt = now;
  menuSession.typeahead += char;
  const repeated = [
    ...menuSession.typeahead
  ].every(value => {
    return value === char;
  });

  const query = repeated ? char : menuSession.typeahead;

  const offset = repeated ? 1 : 0;

  const from = Math.max(highlighted.value, 0);

  for (let index = 0; index < props.options.length; index++) {
    const candidate = (from + index + offset) % props.options.length;

    if (enabled(candidate) && props.options[candidate].label.toLocaleLowerCase().startsWith(query)) {
      highlight(candidate);

      return;
    }
  }
}

/**
 * 处理展开、方向导航、键入查找与确认，忽略输入法组字过程。
 * @param event 触发器收到的键盘事件。
 * @returns {void} 无返回值
 */
function onKeydown(event: KeyboardEvent): void {
  if (props.disabled || event.defaultPrevented || event.isComposing) {
    return;
  }

  if (event.key === "Tab") {
    closePopup();

    return;
  }

  if (event.key === "Escape") {
    if (open.value) {
      event.preventDefault();
      event.stopPropagation();
      closePopup(true);
    }

    return;
  }

  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();

    if (open.value) {
      moveHighlight(event.key === "ArrowDown" ? 1 : -1);
    } else {
      openPopup(enabled(selectedIndex.value) ? selectedIndex.value : (event.key === "ArrowDown" ? firstEnabled() : lastEnabled()));
    }

    return;
  }

  if (event.key === "Home" || event.key === "End") {
    event.preventDefault();
    const index = event.key === "Home" ? firstEnabled() : lastEnabled();

    if (open.value) {
      highlight(index);
    } else {
      openPopup(index);
    }

    return;
  }

  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();

    if (!open.value) {
      openPopup();
    } else if (enabled(highlighted.value)) {
      selectOption(highlighted.value);
    }

    return;
  }

  if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();

    if (!open.value) {
      openPopup();
    }

    searchByTyping(event.key);
  }
}

watch(() => {
  return props.disabled;
}, disabled => {
  if (disabled) {
    closePopup();
  }
});
watch(() => {
  return props.options;
}, () => {
  if (!open.value) {
    return;
  }

  highlight(enabled(selectedIndex.value) ? selectedIndex.value : firstEnabled());
  schedulePosition();
});
watch(() => {
  return props.modelValue;
}, () => {
  if (open.value) {
    highlight(enabled(selectedIndex.value) ? selectedIndex.value : firstEnabled());
  }
});
onBeforeUnmount(() => {
  return closePopup();
});
</script>

<template>
  <span class="ms-select">
    <button
      :id="triggerId"
      ref="trigger"
      type="button"
      role="combobox"
      class="ms-select-trigger"
      :disabled="disabled"
      :aria-label="label"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-controls="open ? listId : undefined"
      :aria-activedescendant="activeDescendant"
      :title="selectedLabel"
      @click="togglePopup"
      @keydown="onKeydown"
    >
      <span
        class="ms-select-value"
        :class="{ placeholder: selectedIndex < 0 }"
      >
        {{ selectedLabel }}
      </span>
      <svg
        class="ms-select-chevron"
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m1 4 5 5 5-5" />
      </svg>
    </button>
    <Teleport
      v-if="open"
      :to="portalTarget"
    >
      <div
        :id="listId"
        ref="popup"
        role="listbox"
        :aria-label="label"
        class="ms-select-popup"
        :style="popupStyle"
      >
        <div
          v-for="(option, index) in options"
          :id="optionId(index)"
          :key="option.value"
          role="option"
          :aria-selected="index === selectedIndex"
          :aria-disabled="option.disabled || undefined"
          :data-option-index="index"
          class="ms-select-option"
          :class="{ highlighted: index === highlighted, selected: index === selectedIndex, disabled: option.disabled }"
          @pointermove="event => { if (event.pointerType === 'mouse' && !option.disabled) highlight(index, false); }"
          @mousedown.prevent
          @click.stop="selectOption(index)"
        >
          <span>{{ option.label }}</span>
          <svg
            v-if="index === selectedIndex"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m4 12 5 5L20 6" />
          </svg>
        </div>
        <div
          v-if="options.length === 0"
          role="option"
          aria-selected="false"
          aria-disabled="true"
          class="ms-select-option disabled"
        >
          暂无可选项
        </div>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.ms-select {
  display: block;
  width: 100%;
  min-width: 0;
}

.ms-select-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid var(--ms-border, var(--vp-c-divider));
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
  background: var(--ms-surface, var(--vp-c-bg));
  width: 100%;
  min-width: 0;
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 14px;
  font-weight: 400;
  text-align: left;
  color: var(--vp-c-text-1);
  transition:
    background-color var(--ms-motion-fast, 160ms),
    border-color var(--ms-motion-fast, 160ms);
  gap: 8px;
}

.ms-select-value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ms-select-value.placeholder {
  color: var(--vp-c-text-2);
}

.ms-select-chevron {
  flex: none;
  color: var(--vp-c-text-2);
  transition: transform var(--ms-motion-fast, 160ms);
}

.ms-select-trigger:hover:not(:disabled) {
  border-color: var(--ms-border-strong, var(--vp-c-border));
  background: var(--ms-surface-muted, var(--vp-c-bg-soft));
}

.ms-select-trigger[aria-expanded="true"] {
  border-color: var(--vp-c-brand-1);
}

.ms-select-trigger[aria-expanded="true"] .ms-select-chevron {
  color: var(--vp-c-brand-1);
  transform: rotate(180deg);
}

.ms-select-trigger:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.ms-select-trigger:disabled {
  opacity: 0.6;
  background: var(--ms-surface-muted, var(--vp-c-bg-soft));
  cursor: not-allowed;
}

/* 与全屏选项使用同一套弹层、圆角、留白与品牌色规范。 */
.ms-select-popup {
  position: fixed;
  z-index: 1100;
  padding: 6px;
  border: 1px solid var(--ms-border, var(--vp-c-divider));
  border-radius: var(--ms-radius-md, 10px);
  box-shadow: var(--ms-shadow-popover);
  box-sizing: border-box;
  background: var(--ms-surface, var(--vp-c-bg));
  overflow: auto;
  color: var(--vp-c-text-1);
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--ms-border-strong) transparent;
}

.ms-select-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px var(--ms-form-padding, 12px);
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
  width: 100%;
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  gap: 8px;
}

.ms-select-option > span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.ms-select-option > svg {
  flex: none;
}

.ms-select-option.highlighted,
.ms-select-option:hover:not(.disabled) {
  background: var(--ms-surface-muted, var(--vp-c-bg-soft));
  color: var(--vp-c-brand-1);
}

.ms-select-option.selected {
  background: var(--vp-c-brand-soft);
  font-weight: 600;
  color: var(--vp-c-brand-1);
}

.ms-select-option.highlighted {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
}

.ms-select-option.disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

@media (max-width: 767px), (pointer: coarse) {
  .ms-select-trigger {
    font-size: 16px;
  }

  .ms-select-option {
    font-size: 14px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ms-select-trigger,
  .ms-select-chevron {
    transition: none;
  }
}

@media (forced-colors: active) {
  .ms-select-trigger,
  .ms-select-popup {
    border-color: ButtonText;
  }

  .ms-select-option.selected {
    background: Highlight;
    color: HighlightText;
    forced-color-adjust: none;
  }

  .ms-select-trigger:focus-visible,
  .ms-select-option.highlighted {
    outline-color: Highlight;
  }

  .ms-select-trigger:disabled,
  .ms-select-option.disabled {
    opacity: 1;
    color: GrayText;
  }
}
</style>
