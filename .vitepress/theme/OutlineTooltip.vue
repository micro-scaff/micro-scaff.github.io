<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, useId } from "vue";
import { onContentUpdated } from "vitepress";

/**
 * 为页面导航提供条件式提示：
 * - 桌面端只有单行省略的标题才显示完整内容；手机端通过目录滚动阅读。
 * - 使用事件委托处理悬停和键盘焦点，路由切换后不必逐个重新绑定目录项。
 * - 提示框挂到 body，以免被右侧导航的滚动容器裁切。
 */
// 每个组件实例拥有独立 ID，供目录链接的 aria-describedby 引用。
const tooltipId = `outline-tooltip-${useId()}`;
// text 为空时不创建提示框；left/top 使用相对视口的 CSS 像素坐标。
const text = ref("");
const left = ref(0);
const top = ref(0);
const tooltip = ref<HTMLElement>();
// 保存当前触发链接，同时用于清理无障碍关联和识别异步定位是否已经过期。
let activeLink: HTMLElement | null = null;

/** 关闭提示时同时清理链接的描述关联，避免引用已被 v-if 移除的节点。 */
function hide(): void {
  activeLink?.removeAttribute("aria-describedby");
  activeLink = null;
  text.value = "";
}

async function show(event: Event): Promise<void> {
  // 事件可能来自链接内部的子元素，因此从目标向上查找实际目录链接。
  const link = event.target instanceof Element
    ? event.target.closest<HTMLElement>(".outline-link")
    : null;
  if (!link) return;
  // 移除主题自带的原生提示，避免完整标题也出现提示或重复弹出。
  link.removeAttribute("title");
  hide();
  const style = getComputedStyle(link);
  // 断点对应主题右侧目录出现的宽度；触屏输入不触发悬停提示。
  // 同时检查 CSS 省略条件和实际溢出量，不能仅凭标题字数猜测是否出现了 …。
  // clientWidth 为 0 表示链接隐藏或尚未布局，此时不应显示提示。
  if (!matchMedia("(min-width: 1280px)").matches
    || (event instanceof PointerEvent && event.pointerType === "touch")
    || style.textOverflow !== "ellipsis"
    || style.whiteSpace !== "nowrap"
    || link.clientWidth === 0
    || link.scrollWidth <= link.clientWidth) return;

  activeLink = link;
  link.setAttribute("aria-describedby", tooltipId);
  text.value = link.textContent?.trim() ?? "";
  const rect = link.getBoundingClientRect();
  // 首次渲染先按最大宽度预留右侧空间：26rem 在默认字号下为 416px，
  // 再加 12px 的视口边距得到 428px；渲染后会用真实尺寸重新校正。
  left.value = Math.max(12, Math.min(rect.left, innerWidth - 428));
  // 默认放在链接下方，与文字保持 8px 间距。
  top.value = rect.bottom + 8;
  // v-if 创建 DOM 后才可读取提示框实际尺寸。
  await nextTick();
  // 等待期间用户可能已经移出或切换链接，旧事件不再调整新提示的位置。
  if (activeLink !== link || !tooltip.value) return;
  const bounds = tooltip.value.getBoundingClientRect();
  left.value = Math.max(12, Math.min(rect.left, innerWidth - bounds.width - 12));
  // 下方空间不足时改放上方，顶部仍至少留出 12px。
  if (top.value + bounds.height > innerHeight - 12) {
    top.value = Math.max(12, rect.top - bounds.height - 8);
  }
}

function leave(event: Event): void {
  // document 接收全页事件，只处理目录链接的离开或失焦。
  if (!(event.target instanceof Element)
    || !event.target.closest(".outline-link")) return;
  if (event instanceof MouseEvent && event.relatedTarget instanceof Node
    && activeLink?.contains(event.relatedTarget)) return;
  // 链接内部子节点之间的移动不关闭提示，真正离开链接才隐藏。
  hide();
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape") hide();
}

async function reset(): Promise<void> {
  hide();
  // 等待 VitePress 更新目录 DOM，再去掉主题重新生成的 title 原生提示。
  await nextTick();
  document.querySelectorAll(".outline-link[title]").forEach(link => {
    link.removeAttribute("title");
  });
}

// VitePress 使用客户端路由，页面更新时组件未必卸载，需主动清理旧提示。
onContentUpdated(reset);
onMounted(() => {
  reset();
  // pointerover/out 和 focusin/out 可以冒泡，适合统一委托到 document。
  // 键盘 Tab 聚焦与鼠标悬停使用相同判断，Escape 可主动关闭提示。
  document.addEventListener("pointerover", show);
  document.addEventListener("pointerout", leave);
  document.addEventListener("focusin", show);
  document.addEventListener("focusout", leave);
  document.addEventListener("keydown", onKey);
  window.addEventListener("resize", hide);
  // scroll 本身不冒泡；捕获阶段监听，才能覆盖右侧目录容器内部的滚动。
  // 滚动或调整窗口后直接关闭，避免提示停在链接之前的位置。
  window.addEventListener("scroll", hide, true);
});
onUnmounted(() => {
  // 成对移除全局监听；scroll 的捕获参数必须与注册时一致。
  hide();
  document.removeEventListener("pointerover", show);
  document.removeEventListener("pointerout", leave);
  document.removeEventListener("focusin", show);
  document.removeEventListener("focusout", leave);
  document.removeEventListener("keydown", onKey);
  window.removeEventListener("resize", hide);
  window.removeEventListener("scroll", hide, true);
});
</script>

<template>
  <!-- 脱离导航容器的 overflow 限制；role 与 aria-describedby 配合描述链接。 -->
  <Teleport to="body">
    <div v-if="text" :id="tooltipId" ref="tooltip" role="tooltip"
      class="outline-tooltip" :style="{ left: `${left}px`, top: `${top}px` }">
      {{ text }}
    </div>
  </Teleport>
</template>

<style scoped>
.outline-tooltip {
  /* 与 getBoundingClientRect 的视口坐标一致，无需叠加页面滚动距离。 */
  position: fixed;
  /* 放在站点导航、目录和其他普通浮层上方。 */
  z-index: 10000;
  width: max-content;
  /* 短标题按内容收缩，长标题最多 26rem，视口两侧各留 12px。 */
  max-width: min(26rem, calc(100vw - 24px));
  padding: 8px 12px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  /* 使用主题变量，明暗模式切换时自动保持配色一致。 */
  background: var(--vp-c-bg-elv);
  color: var(--vp-c-text-1);
  box-shadow: var(--vp-shadow-2);
  font-size: 14px;
  line-height: 1.6;
  white-space: normal;
  /* URL、类型名等连续长字符串也能换行，避免撑出视口。 */
  overflow-wrap: anywhere;
  /* 提示只负责展示，不截获指针，避免遮挡链接或干扰离开事件。 */
  pointer-events: none;
}
@media (min-width: 960px) {
  .outline-tooltip {
    padding: 12px 16px;
    border-color: var(--ms-border);
    border-radius: 10px;
    background: var(--ms-surface);
    box-shadow: 0 8px 16px rgb(0 0 0 / 6%), 0 20px 48px rgb(0 0 0 / 12%);
    font-size: 13px;
    line-height: 1.8;
  }
}
</style>
