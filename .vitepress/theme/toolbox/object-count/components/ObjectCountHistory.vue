<script setup lang="ts">

/** 分页展示本地图片计数摘要，容忍单张缩略图无法读取，删除前通过模态框确认范围。 */
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef
} from "vue";

import UiIcon from "../../../UiIcon.vue";
import {
  formatHistoryTime
} from "../utils/history-service.ts";
import {
  countHistoryRepository
} from "../utils/indexed-db.ts";
import type {
  ICountHistoryItem
} from "../types.ts";

const props = defineProps<{
  activeId?: string;
  busy: boolean;
}>();

const emit = defineEmits<{
  open: [id: string];
  removed: [id?: string];
}>();

interface IHistoryRow {
  id: string;
  updatedAt: number;
  time: string;
  count: number;
  url: string;
}

const PAGE_SIZE = 20;

const list = ref<HTMLDivElement>();

const rows = shallowRef<IHistoryRow[]>([]);

const total = ref(0);

const loading = ref(false);

const removing = ref(false);

const error = ref("");

const query = {
  revision: 0,
  disposed: false
};

const heading = ref<HTMLHeadingElement>();

const dialog = ref<HTMLDialogElement>();

const confirmation = shallowRef<{
  row?: IHistoryRow;
  message: string;
  trigger: HTMLButtonElement;
  previousOverflow: string;
}>();

/**
 * 只为当前列表创建缩略图地址。旧记录的 Blob 失效时保留数量和时间，仍可操作该记录。
 * @param item 摘要仓库中的一条记录。
 * @returns 展示所需的时间、数量、缩略图和分页游标。
 */
function createRow(item: ICountHistoryItem): IHistoryRow {
  let url = "";

  try {
    url = URL.createObjectURL(item.thumbnail);
  } catch {

    // 某条缩略图不可用时，其余记录仍应正常展示。
  }

  return {
    id: item.id,
    updatedAt: item.updatedAt,
    time: formatHistoryTime(item.updatedAt),
    count: item.count,
    url
  };
}

/**
 * 释放已退出列表的缩略图，避免大批量翻页后继续占用内存。
 * @returns {void} 无返回值
 */
function releaseRows(): void {
  for (const row of rows.value) {
    if (row.url) {
      URL.revokeObjectURL(row.url);
    }
  }
}

/**
 * 按更新时间倒序取一页，较早发起的请求不得覆盖新保存的记录。
 * @param append 是否从当前末行继续向后读取。
 * @returns 完成列表更新或显示读取失败提示。
 */
async function load(append = false): Promise<void> {
  if (query.disposed || (append && (loading.value || rows.value.length >= total.value))) {
    return;
  }

  const request = ++query.revision;

  loading.value = true;
  error.value = "";

  try {

    // 部分内置浏览器没有 Array.at 或 Element.scrollTo。
    const cursor = append ? rows.value[rows.value.length - 1] : undefined;

    const page = await countHistoryRepository.list(PAGE_SIZE, cursor);

    if (request !== query.revision) {
      return;
    }

    const next = page.items.map(item => {
      return createRow(item);
    });

    if (!append) {
      releaseRows();

      if (list.value) {
        list.value.scrollTop = 0;
      }
    }

    rows.value = append ? [
      ...rows.value,
      ...next
    ] : next;
    total.value = next.length === 0 ? rows.value.length : page.total;
  } catch {
    if (request === query.revision) {
      error.value = "无法读取本地历史，请检查浏览器的存储权限。";
    }
  } finally {
    if (request === query.revision) {
      loading.value = false;
    }
  }
}

/**
 * 接近列表底部时预取下一页，同时保留键盘可用的加载按钮。
 * @returns {void} 无返回值
 */
function loadOnScroll(): void {
  const el = list.value;

  if (el && !error.value && el.scrollHeight - el.scrollTop - el.clientHeight < 48) {
    void load(true);
  }
}

/**
 * 在浏览器顶层展示确认框，默认聚焦取消，避免按回车误删。
 * @param event 触发确认的按钮点击事件，用于取消后恢复焦点。
 * @param row 要删除的记录，省略时清空所有计数历史。
 * @returns 确认框渲染并打开后完成。
 */
async function requestRemoval(event: MouseEvent, row?: IHistoryRow): Promise<void> {
  if (props.busy || removing.value || confirmation.value || !(event.currentTarget instanceof HTMLButtonElement)) {
    return;
  }

  confirmation.value = {
    row,
    message: row
      ? `将从当前浏览器删除 ${row.time} 的计数记录（${row.count} 个）及对应图片。删除后无法恢复。`
      : `将从当前浏览器删除全部 ${total.value} 条图片计数记录及对应图片。清空后无法恢复。`,
    trigger: event.currentTarget,
    previousOverflow: document.body.style.overflow
  };
  await nextTick();

  if (!confirmation.value || !dialog.value) {
    return;
  }

  try {
    dialog.value.showModal();
    document.body.style.overflow = "hidden";
  } catch {
    // eslint-disable-next-line no-alert -- 内置浏览器缺少或禁止 showModal 时仍需用户明确确认。
    if (window.confirm?.(confirmation.value.message)) {
      await remove();
    } else {
      closeConfirmation();
    }
  }
}

/**
 * 关闭确认框，恢复原有滚动设置。删除后原按钮可能消失，焦点回到历史标题。
 * @param confirmed 是否已确认删除，默认按取消处理。
 * @returns {void} 无返回值
 */
function closeConfirmation(confirmed = false): void {
  const pending = confirmation.value;

  if (!pending) {
    return;
  }

  dialog.value?.close?.();
  document.body.style.overflow = pending.previousOverflow;
  confirmation.value = undefined;

  if (!query.disposed) {
    const target = confirmed ? heading.value : pending.trigger;

    target?.focus({
      preventScroll: true
    });
  }
}

/**
 * 仅在用户明确确认并且本机事务成功后取消选中状态。
 * @returns 删除后刷新本地列表，失败时保留记录并提示。
 */
async function remove(): Promise<void> {
  if (props.busy || removing.value || !confirmation.value) {
    return;
  }

  const {
    row
  } = confirmation.value;

  closeConfirmation(true);
  removing.value = true;

  try {
    if (row) {
      await countHistoryRepository.remove(row.id);
    } else {
      await countHistoryRepository.clear();
    }

    emit("removed", row?.id);
    await load();
  } catch {
    error.value = "删除失败，请重试。";
  } finally {
    removing.value = false;
  }
}

/**
 * 保存新结果后从首条记录重新展示。
 * @returns {void} 无返回值
 */
function refresh(): void {
  closeConfirmation();
  void load();
}

defineExpose({
  refresh
});
onMounted(refresh);
onBeforeUnmount(() => {
  query.disposed = true;
  query.revision++;
  closeConfirmation();
  releaseRows();
});
</script>

<template>
  <section
    class="count-history"
    aria-label="历史记录"
  >
    <div class="history-heading">
      <UiIcon
        name="history"
        :size="18"
      />
      <h3
        ref="heading"
        tabindex="-1"
      >
        历史记录
      </h3>
      <span class="history-total">
        {{ total }}
      </span>
      <button
        v-if="total"
        type="button"
        class="clear"
        :disabled="busy || removing"
        @click="requestRemoval($event)"
      >
        清空历史
      </button>
    </div>
    <Teleport to="body">
      <dialog
        v-if="confirmation"
        ref="dialog"
        class="confirmation"
        aria-modal="true"
        aria-labelledby="count-removal-title"
        aria-describedby="count-removal-detail"
        @cancel.prevent="closeConfirmation()"
      >
        <h3 id="count-removal-title">
          {{ confirmation.row ? '删除这条计数记录？' : '清空全部计数历史？' }}
        </h3>
        <div
          id="count-removal-detail"
          class="confirmation-detail"
        >
          <img
            v-if="confirmation.row?.url"
            :src="confirmation.row.url"
            alt=""
            width="52"
            height="52"
          />
          <p>{{ confirmation.message }}</p>
        </div>
        <div class="confirmation-actions">
          <button
            type="button"
            autofocus
            @click="closeConfirmation()"
          >
            取消
          </button>
          <button
            type="button"
            class="confirm"
            :disabled="busy || removing"
            @click="remove"
          >
            {{ confirmation.row ? '确认删除' : '确认清空' }}
          </button>
        </div>
      </dialog>
    </Teleport>
    <p
      v-if="error"
      class="failure"
      role="alert"
    >
      {{ error }}
      <button
        type="button"
        @click="refresh"
      >
        刷新列表
      </button>
    </p>
    <div
      v-if="rows.length > 0"
      ref="list"
      class="history-list"
      @scroll.passive="loadOnScroll"
    >
      <ul>
        <li
          v-for="row in rows"
          :key="row.id"
          :class="{ current: row.id === activeId }"
        >
          <button
            class="entry"
            type="button"
            :aria-pressed="row.id === activeId"
            :disabled="busy || removing"
            @click="emit('open', row.id)"
          >
            <span class="info">
              <time>{{ row.time }}</time>
              <strong>{{ row.count }} 个</strong>
            </span>
            <img
              v-if="row.url"
              :src="row.url"
              alt=""
              width="48"
              height="48"
              loading="lazy"
            />
          </button>
          <button
            type="button"
            class="delete"
            :aria-label="`删除 ${row.time} 的记录`"
            title="删除记录"
            :disabled="busy || removing"
            @click="requestRemoval($event, row)"
          >
            <svg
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
              <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v6m4-6v6" />
            </svg>
          </button>
        </li>
      </ul>
      <button
        v-if="rows.length < total"
        class="more"
        type="button"
        :disabled="loading"
        @click="load(true)"
      >
        {{ loading ? '加载中…' : '加载更多' }}
      </button>
    </div>
    <p
      v-else-if="!error"
      class="empty"
      role="status"
    >
      {{ loading ? '正在读取本地记录…' : '暂无记录，识别完成后会自动保存在这里。' }}
    </p>
  </section>
</template>

<style scoped>
.count-history {
  min-width: 0;
}

.confirmation {
  position: fixed;
  margin: auto;
  padding: clamp(16px, 5vw, 24px);
  border: 1px solid var(--ms-border);
  border-radius: var(--ms-radius-lg);
  box-shadow: var(--ms-shadow-dialog);
  box-sizing: border-box;
  background: var(--ms-surface);
  width: min(400px, 100vw - 32px);
  max-height: calc(100vh - 32px);
  max-height: calc(100dvh - 32px);
  overflow: auto;
  color: var(--vp-c-text-1);
  inset: 0;
  overscroll-behavior: contain;
}

.confirmation::backdrop {
  background: var(--ms-backdrop);
}

.confirmation h3 {
  margin: 0;
  line-height: 1.4;
  font-size: 18px;
  font-weight: 600;
}

.confirmation-detail {
  display: flex;
  align-items: center;
  margin: 12px 0 20px;
  gap: 12px;
  line-height: 1.65;
  font-size: 14px;
  color: var(--vp-c-text-2);
  overflow-wrap: anywhere;
}

.confirmation-detail img {
  flex: none;
  border-radius: var(--ms-form-radius);
  background: var(--ms-surface-muted);
  width: 52px;
  height: 52px;
  object-fit: contain;
}

.confirmation-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 12px;
}

.confirmation button {
  padding: 8px 16px;
  border: 1px solid var(--ms-border-strong);
  border-radius: var(--ms-form-radius);
  min-width: 88px;
  font-size: 14px;
  font-weight: 600;
}

.confirmation button:first-child:hover {
  background: var(--ms-surface-muted);
}

.confirmation .confirm {
  border-color: transparent;
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
}

.confirmation .confirm:enabled:hover {
  border-color: currentcolor;
}

@media (max-height: 300px) {
  .confirmation {
    padding: 14px 16px;
  }

  .confirmation-detail {
    margin: 8px 0 12px;
  }
}

.history-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin-bottom: 10px;
  min-height: 34px;
  gap: 7px;
}

.history-heading h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.history-total {
  padding: 1px 7px;
  border-radius: 12px;
  background: var(--tool-muted);
  font-size: 12px;
  color: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}

button {
  min-width: 44px;
  min-height: 44px;
  cursor: pointer;
}

button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
}

button:disabled {
  cursor: wait;
}

.clear,
.delete {
  margin-left: auto;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.clear {
  padding-inline: 6px;
}

.delete {
  display: grid;
  flex: none;
  border-radius: var(--ms-form-radius);
  width: 44px;
  place-items: center;
}

.clear:enabled:hover,
.delete:enabled:hover {
  color: var(--vp-c-danger-1);
}

.history-list {
  max-height: clamp(220px, 36vh, 480px);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.history-list ul {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  margin: 0;
  padding: 0;
  gap: 6px;
  list-style: none;
}

.history-list li {
  display: flex;
  align-items: center;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius);
}

.history-list li:hover {
  background: var(--tool-muted);
}

.history-list li.current {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.current strong {
  color: var(--vp-c-brand-1);
}

.entry {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-between;
  padding: 9px 0 9px 12px;
  border-radius: var(--ms-form-radius);
  min-width: 0;
  text-align: left;
  gap: 6px;
  font-variant-numeric: tabular-nums;
}

.info {
  display: grid;
  min-width: 0;
  gap: 3px;
  overflow-wrap: anywhere;
}

.info time {
  line-height: 1.45;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.entry img {
  flex: none;
  border-radius: 6px;
  background: var(--tool-surface);
  width: 48px;
  height: 48px;
  object-fit: contain;
}

.empty,
.failure,
.more {
  padding: 12px 0;
  line-height: 1.7;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.failure {
  color: var(--vp-c-danger-1);
}

.more,
.failure button {
  color: var(--vp-c-brand-1);
}

.more {
  width: 100%;
}
</style>
