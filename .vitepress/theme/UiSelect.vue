<script setup lang="ts" generic="T extends string | number">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue';

type Option<V> = { value: V; label: string; disabled?: boolean };
const props = withDefaults(defineProps<{
  modelValue: T;
  options: readonly Option<T>[];
  label: string;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
}>(), { disabled: false, placeholder: '请选择' });
const emit = defineEmits<{
  'update:modelValue': [value: T];
  change: [value: T];
}>();

// 触发器始终留在原表单中；选项通过 Teleport 避开滚动面板的 overflow 裁剪。
// 原生全屏的元素处于浏览器 top layer，必须把菜单传送到该元素内部。
const uid = useId();
const triggerId = computed(() => props.id || `ms-select-${uid}`);
const listId = computed(() => `${triggerId.value}-options`);
const trigger = ref<HTMLButtonElement | null>(null);
const popup = ref<HTMLElement | null>(null);
const portalTarget = shallowRef<Element | string>('body');
const open = ref(false);
const highlighted = ref(-1);
const selectedIndex = computed(() => props.options.findIndex(option => option.value === props.modelValue));
const selectedLabel = computed(() => props.options[selectedIndex.value]?.label ?? props.placeholder);
const optionId = (index: number) => `${listId.value}-${index}`;
const activeDescendant = computed(() => open.value && highlighted.value >= 0 ? optionId(highlighted.value) : undefined);
const MENU_GAP = 8;
const VIEWPORT_MARGIN = 8;
const MAX_MENU_HEIGHT = 360;
const MIN_MENU_WIDTH = 160;
const popupStyle = ref<Record<string, string>>({ visibility: 'hidden' });
let frame = 0;
let resizeObserver: ResizeObserver | undefined;
let activeViewport: VisualViewport | null = null;
let typeahead = '';
let lastTypedAt = 0;

function enabled(index: number) {
  return index >= 0 && index < props.options.length && !props.options[index].disabled;
}
function firstEnabled() { return props.options.findIndex(option => !option.disabled); }
function lastEnabled() {
  for (let index = props.options.length - 1; index >= 0; index--) if (enabled(index)) return index;
  return -1;
}

function scrollHighlightedIntoView() {
  const menu = popup.value;
  if (!menu || highlighted.value < 0) return;
  const option = menu.querySelector<HTMLElement>(`[data-option-index="${highlighted.value}"]`);
  if (!option) return;
  const menuRect = menu.getBoundingClientRect();
  const optionRect = option.getBoundingClientRect();
  if (optionRect.top < menuRect.top + 6) menu.scrollTop -= menuRect.top + 6 - optionRect.top;
  else if (optionRect.bottom > menuRect.bottom - 6) menu.scrollTop += optionRect.bottom - menuRect.bottom + 6;
}

function highlight(index: number, ensureVisible = true) {
  highlighted.value = enabled(index) ? index : -1;
  if (ensureVisible) void nextTick(scrollHighlightedIntoView);
}

function moveHighlight(delta: number) {
  let index = highlighted.value;
  if (index < 0) { highlight(delta > 0 ? firstEnabled() : lastEnabled()); return; }
  for (index += delta; index >= 0 && index < props.options.length; index += delta) {
    if (enabled(index)) { highlight(index); return; }
  }
}

/** 当锚点因切换 v-show、滚动或裁剪完全不可见时，关闭菜单而不是留下悬浮内容。 */
function anchorVisible(element: HTMLElement, rect: DOMRect) {
  if (!element.isConnected || rect.width <= 0 || rect.height <= 0) return false;
  for (let ancestor = element.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    if (!/(auto|scroll|hidden|clip)/.test(`${style.overflowX} ${style.overflowY}`)) continue;
    const bounds = ancestor.getBoundingClientRect();
    if (/(auto|scroll|hidden|clip)/.test(style.overflowX) && (rect.right <= bounds.left || rect.left >= bounds.right)) return false;
    if (/(auto|scroll|hidden|clip)/.test(style.overflowY) && (rect.bottom <= bounds.top || rect.top >= bounds.bottom)) return false;
  }
  return true;
}

/** 优先向下展开；空间不足时向上，菜单宽度和可滚动高度始终限制在当前可视区域。 */
function positionPopup() {
  if (!open.value || !trigger.value) return;
  const element = trigger.value;
  const rect = element.getBoundingClientRect();
  if (!anchorVisible(element, rect)) { closePopup(); return; }
  const viewport = window.visualViewport;
  const leftEdge = viewport?.offsetLeft ?? 0;
  const topEdge = viewport?.offsetTop ?? 0;
  const rightEdge = leftEdge + (viewport?.width ?? document.documentElement.clientWidth);
  const bottomEdge = topEdge + (viewport?.height ?? window.innerHeight);
  const panel = element.closest('.toolbox-panel.is-page-fullscreen');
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
  if (width <= 0 || available <= 0) { closePopup(); return; }
  popupStyle.value = {
    left: `${left}px`, width: `${width}px`,
    top: `${placeAbove ? rect.top - MENU_GAP : rect.bottom + MENU_GAP}px`,
    transform: placeAbove ? 'translateY(-100%)' : 'none',
    maxHeight: `${available}px`, visibility: popup.value ? 'visible' : 'hidden'
  };
}

function schedulePosition(event?: Event) {
  // 菜单自己的滚动不改变锚点，无需重复执行定位。
  if (event?.target instanceof Node && popup.value?.contains(event.target)) return;
  if (frame || !open.value) return;
  frame = window.requestAnimationFrame(() => { frame = 0; positionPopup(); });
}
function isInside(event: Event) {
  const path = event.composedPath();
  return !!(trigger.value && path.includes(trigger.value)) || !!(popup.value && path.includes(popup.value));
}
function onOutside(event: Event) { if (!isInside(event)) closePopup(); }
function onFullscreenChange() { closePopup(); }

function attachListeners() {
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('focusin', onOutside, true);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  window.addEventListener('resize', schedulePosition);
  window.addEventListener('scroll', schedulePosition, true);
  activeViewport = window.visualViewport;
  activeViewport?.addEventListener('resize', schedulePosition);
  activeViewport?.addEventListener('scroll', schedulePosition);
  if (typeof ResizeObserver !== 'undefined' && trigger.value) {
    resizeObserver = new ResizeObserver(() => schedulePosition());
    resizeObserver.observe(trigger.value);
  }
}
function detachListeners() {
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('focusin', onOutside, true);
  document.removeEventListener('fullscreenchange', onFullscreenChange);
  window.removeEventListener('resize', schedulePosition);
  window.removeEventListener('scroll', schedulePosition, true);
  activeViewport?.removeEventListener('resize', schedulePosition);
  activeViewport?.removeEventListener('scroll', schedulePosition);
  activeViewport = null;
  resizeObserver?.disconnect();
  resizeObserver = undefined;
  if (frame) window.cancelAnimationFrame(frame);
  frame = 0;
}

function openPopup(initial?: number) {
  if (open.value || props.disabled) return;
  // 某些浏览器鼠标点击按钮并不会自动获得焦点，显式聚焦以便立即使用键盘操作。
  trigger.value?.focus({ preventScroll: true });
  highlighted.value = initial ?? (enabled(selectedIndex.value) ? selectedIndex.value : firstEnabled());
  portalTarget.value = document.fullscreenElement || 'body';
  popupStyle.value = { visibility: 'hidden' };
  open.value = true;
  positionPopup();
  if (!open.value) return;
  attachListeners();
  void nextTick(() => {
    if (!open.value) return;
    positionPopup();
    void nextTick(scrollHighlightedIntoView);
  });
}
function closePopup(restoreFocus = false) {
  if (!open.value) return;
  open.value = false;
  highlighted.value = -1;
  typeahead = '';
  lastTypedAt = 0;
  detachListeners();
  if (restoreFocus) trigger.value?.focus({ preventScroll: true });
}
function togglePopup() {
  if (open.value) closePopup();
  else openPopup();
}
function selectOption(index: number) {
  if (!enabled(index) || props.disabled) return;
  const value = props.options[index].value;
  closePopup(true);
  // 键盘浏览仅改变高亮；只有用户最终确认不同的值才提交一次 change。
  if (value !== props.modelValue) {
    emit('update:modelValue', value);
    emit('change', value);
  }
}

function searchByTyping(key: string) {
  const now = Date.now();
  const char = key.toLocaleLowerCase();
  if (now - lastTypedAt > 600) typeahead = '';
  lastTypedAt = now;
  typeahead += char;
  const repeated = [...typeahead].every(value => value === char);
  const query = repeated ? char : typeahead;
  const offset = repeated ? 1 : 0;
  const from = highlighted.value >= 0 ? highlighted.value : 0;
  for (let index = 0; index < props.options.length; index++) {
    const candidate = (from + index + offset) % props.options.length;
    if (enabled(candidate) && props.options[candidate].label.toLocaleLowerCase().startsWith(query)) {
      highlight(candidate);
      return;
    }
  }
}
function onKeydown(event: KeyboardEvent) {
  if (props.disabled || event.defaultPrevented || event.isComposing) return;
  if (event.key === 'Tab') { closePopup(); return; }
  if (event.key === 'Escape') {
    if (open.value) { event.preventDefault(); event.stopPropagation(); closePopup(true); }
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!open.value) openPopup(enabled(selectedIndex.value) ? selectedIndex.value : (event.key === 'ArrowDown' ? firstEnabled() : lastEnabled()));
    else moveHighlight(event.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    const index = event.key === 'Home' ? firstEnabled() : lastEnabled();
    if (open.value) highlight(index); else openPopup(index);
    return;
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    if (!open.value) openPopup();
    else if (enabled(highlighted.value)) selectOption(highlighted.value);
    return;
  }
  if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    if (!open.value) openPopup();
    searchByTyping(event.key);
  }
}

watch(() => props.disabled, disabled => { if (disabled) closePopup(); });
watch(() => props.options, () => {
  if (!open.value) return;
  highlight(enabled(selectedIndex.value) ? selectedIndex.value : firstEnabled());
  schedulePosition();
});
watch(() => props.modelValue, () => {
  if (open.value) highlight(enabled(selectedIndex.value) ? selectedIndex.value : firstEnabled());
});
onBeforeUnmount(() => closePopup());
</script>

<template>
  <span class="ms-select">
    <button :id="triggerId" ref="trigger" type="button" role="combobox" class="ms-select-trigger"
      :disabled="disabled" :aria-label="label" aria-haspopup="listbox" :aria-expanded="open"
      :aria-controls="open ? listId : undefined" :aria-activedescendant="activeDescendant"
      :title="selectedLabel" @click="togglePopup" @keydown="onKeydown">
      <span class="ms-select-value" :class="{ placeholder: selectedIndex < 0 }">{{ selectedLabel }}</span>
      <svg class="ms-select-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m1 4 5 5 5-5" /></svg>
    </button>
    <Teleport v-if="open" :to="portalTarget">
      <div :id="listId" ref="popup" role="listbox" :aria-label="label" class="ms-select-popup" :style="popupStyle">
        <div v-for="(option, index) in options" :id="optionId(index)" :key="option.value" role="option"
          :aria-selected="index === selectedIndex" :aria-disabled="option.disabled || undefined"
          :data-option-index="index" class="ms-select-option" :class="{ highlighted: index === highlighted, selected: index === selectedIndex, disabled: option.disabled }"
          @pointermove="event => { if (event.pointerType === 'mouse' && !option.disabled) highlight(index, false); }" @mousedown.prevent @click.stop="selectOption(index)">
          <span>{{ option.label }}</span>
          <svg v-if="index === selectedIndex" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12 5 5L20 6" /></svg>
        </div>
        <div v-if="!options.length" role="option" aria-selected="false" aria-disabled="true" class="ms-select-option disabled">暂无可选项</div>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.ms-select { display: block; width: 100%; min-width: 0; }
.ms-select-trigger {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  width: 100%; min-width: 0; min-height: var(--ms-form-height, 44px); padding: 8px var(--ms-form-padding, 12px);
  box-sizing: border-box; border: 1px solid var(--ms-border, var(--vp-c-divider)); border-radius: var(--ms-form-radius, 8px);
  background: var(--ms-surface, var(--vp-c-bg)); color: var(--vp-c-text-1); font-size: 14px; font-weight: 400;
  line-height: var(--ms-form-line-height, 20px); text-align: left; cursor: pointer;
  transition: background-color var(--ms-motion-fast, 160ms), border-color var(--ms-motion-fast, 160ms);
}
.ms-select-value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ms-select-value.placeholder { color: var(--vp-c-text-2); }
.ms-select-chevron { flex: none; color: var(--vp-c-text-2); transition: transform var(--ms-motion-fast, 160ms); }
.ms-select-trigger:hover:not(:disabled) { border-color: var(--ms-border-strong, var(--vp-c-border)); background: var(--ms-surface-muted, var(--vp-c-bg-soft)); }
.ms-select-trigger[aria-expanded='true'] { border-color: var(--vp-c-brand-1); }
.ms-select-trigger[aria-expanded='true'] .ms-select-chevron { color: var(--vp-c-brand-1); transform: rotate(180deg); }
.ms-select-trigger:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.ms-select-trigger:disabled { cursor: not-allowed; opacity: .6; background: var(--ms-surface-muted, var(--vp-c-bg-soft)); }
/* 与全屏选项使用同一套弹层、圆角、留白与品牌色规范。 */
.ms-select-popup {
  position: fixed; z-index: 1100; box-sizing: border-box; padding: 6px; overflow: auto; overscroll-behavior: contain;
  border: 1px solid var(--ms-border, var(--vp-c-divider)); border-radius: var(--ms-radius-md, 10px);
  background: var(--ms-surface, var(--vp-c-bg)); box-shadow: var(--ms-shadow-popover);
  color: var(--vp-c-text-1); scrollbar-width: thin; scrollbar-color: var(--ms-border-strong) transparent;
}
.ms-select-option {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; box-sizing: border-box;
  width: 100%; min-height: var(--ms-form-height, 44px); padding: 8px var(--ms-form-padding, 12px);
  border-radius: var(--ms-form-radius, 8px); font-size: 13px; font-weight: 500;
  line-height: var(--ms-form-line-height, 20px); text-align: left; cursor: pointer;
}
.ms-select-option > span { min-width: 0; overflow-wrap: anywhere; }
.ms-select-option > svg { flex: none; }
.ms-select-option.highlighted, .ms-select-option:hover:not(.disabled) { color: var(--vp-c-brand-1); background: var(--ms-surface-muted, var(--vp-c-bg-soft)); }
.ms-select-option.selected { color: var(--vp-c-brand-1); font-weight: 600; background: var(--vp-c-brand-soft); }
.ms-select-option.highlighted { outline: 2px solid var(--vp-c-brand-1); outline-offset: -2px; }
.ms-select-option.disabled { opacity: .6; cursor: not-allowed; }
@media (max-width: 767px), (pointer: coarse) {
  .ms-select-trigger { font-size: 16px; }
  .ms-select-option { font-size: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  .ms-select-trigger, .ms-select-chevron { transition: none; }
}
@media (forced-colors: active) {
  .ms-select-trigger, .ms-select-popup { border-color: ButtonText; }
  .ms-select-option.selected { color: HighlightText; background: Highlight; forced-color-adjust: none; }
  .ms-select-trigger:focus-visible, .ms-select-option.highlighted { outline-color: Highlight; }
  .ms-select-trigger:disabled, .ms-select-option.disabled { color: GrayText; opacity: 1; }
}
</style>
