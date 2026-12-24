<script setup lang="ts">

/**
 * Markdown 记事工作区：编辑内容经防抖写入本地草稿，切换文件前立即保存。
 * 文件列表、当前编辑和预览分开维护；存储异常通过界面提示，避免把失败误认为已保存。
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch
} from "vue";

import {
  useRouter
} from "vitepress";

import UiIcon from "../../UiIcon.vue";
import SafeMarkdown from "./components/SafeMarkdown.vue";
import {
  MAX_MARKDOWN_LENGTH
} from "./utils/limits.ts";
import type {
  IDraft,
  IDraftState
} from "./utils/markdown-drafts.ts";
import {
  DRAFT_STORAGE_KEY,
  MAX_DRAFTS,
  MAX_DRAFT_NAME_LENGTH,
  emptyDraftState,
  loadDraftState,
  saveDraftState,
  createDraft,
  upsertDraft,
  removeDraft,
  markdownFilename
} from "./utils/markdown-drafts.ts";

interface IConfirmation {
  kind: "delete" | "clear" | "sample";
  id: string;
  filename: string;
}

const props = defineProps<{
  active: boolean;
  fullscreen?: boolean;
}>();

const emit = defineEmits<{ copy: [content: string] }>();

const router = useRouter();

const state = ref<IDraftState>(emptyDraftState());

const working = ref<IDraft | null>(null);

const ready = ref(false);

const saveError = ref("");

const message = ref("");

const query = ref("");

const historyOpen = ref(false);

const confirmation = ref<IConfirmation | null>(null);

const cancelButton = ref<HTMLButtonElement | null>(null);

const nameInput = ref<HTMLInputElement | null>(null);

const contentInput = ref<HTMLTextAreaElement | null>(null);

const historyList = ref<HTMLUListElement | null>(null);

// 每个编辑器实例单独跟踪防抖任务、弹窗焦点和接管前的导航守卫。
const session: {
  returnFocus?: HTMLElement;
  saveTimer?: ReturnType<typeof setTimeout>;
  previousRouteGuard?: typeof router.onBeforeRouteChange;
  routeGuard?: typeof router.onBeforeRouteChange;
} = {};

const storedDraft = computed(() => {
  return state.value.drafts.find(draft => {
    return draft.id === working.value?.id;
  });
});

const dirty = computed(() => {
  const draft = working.value;

  if (!draft) {
    return false;
  }

  const stored = storedDraft.value;

  return stored ? stored.name !== draft.name || stored.content !== draft.content : Boolean(draft.name || draft.content);
});

const filename = computed(() => {
  return (working.value ? getFilename(working.value) : "");
});

const historyEntries = computed(() => {
  return state.value.drafts.map(draft => {
    return {
      ...draft,
      filename: getFilename(draft),
      displayTime: formatTime(draft.updatedAt)
    };
  });
});

const visibleDrafts = computed(() => {
  const term = query.value.trim().toLocaleLowerCase("zh-CN");

  return historyEntries.value.filter(draft => {
    return !term || draft.filename.toLocaleLowerCase("zh-CN").includes(term);
  });
});

const saveLabel = computed(() => {
  if (!ready.value) {
    return "正在读取本地文件…";
  }

  if (saveError.value) {
    return "本次暂存失败";
  }

  if (dirty.value) {
    return "正在等待暂存…";
  }

  if (storedDraft.value) {
    return `已暂存 · ${formatTime(storedDraft.value.updatedAt)}`;
  }

  return "尚未暂存";
});

const confirmationText = computed(() => {
  if (!confirmation.value) {
    return "";
  }

  if (confirmation.value.kind === "delete") {
    return `删除「${confirmation.value.filename}」？此文件将从本地历史中移除。`;
  }

  if (confirmation.value.kind === "clear") {
    return "清空当前文件的正文？文件名和历史中的其他文件会保留。";
  }

  return "用示例替换当前正文？当前正文将被覆盖。";
});

const sample = [
  "# 开发笔记",
  "",
  "用 **Markdown** 整理技术知识。",
  "",
  "## 今日计划",
  "",
  "- [x] 阅读文档",
  "- [ ] 整理代码示例",
  "",
  "> 保持好奇，记录实践。",
  "",
  "```js",
  "const greeting = \"Hello, Micro Scaff!\";",
  "```",
  "",
  "| 技术 | 用途 |",
  "| --- | --- |",
  "| Vue | UI 组件 |",
  "| Vite | 前端构建 |"
].join("\n");

/**
 * 按名称、正文标题和创建时间的优先级生成文件名。
 * @param draft 待展示或导出的草稿。
 * @returns 可安全用于下载的 Markdown 文件名。
 */
function getFilename(draft: IDraft): string {
  return markdownFilename(draft.name, draft.content, new Date(draft.createdAt));
}

/**
 * 把草稿时间转换为本地时间，历史列表和保存状态使用相同格式。
 * @param date 草稿记录中的 ISO 时间字符串。
 * @returns 本地月、日、小时和分钟。
 */
function formatTime(date: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(new Date(date));
}

/**
 * 清除成功提示并显示本地存储错误，保留未暂存的当前输入。
 * @param error 读写草稿时捕获的异常。
 * @returns {void} 无返回值
 */
function reportError(error: unknown): void {
  message.value = "";
  saveError.value = error instanceof Error && error.message ? error.message : "无法访问浏览器本地存储。";
}

/**
 * 撤销尚未开始的延迟暂存，避免切换文件后误写下一份草稿。
 * @returns {void} 无返回值
 */
function cancelTimer(): void {
  if (session.saveTimer !== undefined) {
    clearTimeout(session.saveTimer);
  }

  session.saveTimer = undefined;
}

/**
 * 取消待执行的操作，复制目标草稿作为编辑副本。
 * @param draft 将要显示的草稿，编辑不会直接修改历史记录。
 * @returns {void} 无返回值
 */
function activate(draft: IDraft): void {
  cancelTimer();
  confirmation.value = null;
  working.value = {
    ...draft
  };
}

/**
 * 先读取最新历史再按标识合并当前文件，避免覆盖其他标签页的新增记录。
 * @param force 为 true 时连空白或未修改的草稿也写入，默认只保存已修改内容。
 * @returns 无需写入或写入成功时返回 true，失败返回 false 并保留编辑内容。
 */
function persistCurrent(force = false): boolean {
  cancelTimer();

  if (!ready.value || !working.value) {
    return true;
  }

  if (!force && !dirty.value) {
    return true;
  }

  try {
    const storage = window.localStorage;

    const latest = loadDraftState(storage);

    const next = upsertDraft(latest, working.value);

    state.value = saveDraftState(storage, next);
    saveError.value = "";

    return true;
  } catch (error) {
    reportError(error);

    return false;
  }
}

/**
 * 立即暂存当前文件并在成功后反馈，允许显式保存空文件。
 * @returns {void} 无返回值
 */
function manualSave(): void {
  if (persistCurrent(true)) {
    message.value = "当前文件已暂存。";
  }
}

/**
 * 先暂存当前编辑，再创建并选中新文件，存储失败时保留原工作区。
 * @returns {void} 无返回值
 */
function newFile(): void {
  if (!persistCurrent()) {
    return;
  }

  try {
    const storage = window.localStorage;

    const latest = loadDraftState(storage);

    const draft = createDraft();

    state.value = saveDraftState(storage, upsertDraft(latest, draft));
    activate(draft);
    query.value = "";
    historyOpen.value = false;
    saveError.value = "";
    message.value = "已新建文件，可以输入文件名和正文。";
    void nextTick(() => {
      return nameInput.value?.focus();
    });
  } catch (error) {
    reportError(error);
  }
}

/**
 * 切换草稿并保留历史列表的位置和焦点，当前内容无法暂存时留在原文件。
 * @param id 选中的历史草稿标识。
 * @param event 用于恢复焦点的列表点击事件。
 * @returns {void} 无返回值
 */
function openFile(id: string, event: MouseEvent): void {
  if (working.value?.id === id || !persistCurrent()) {
    return;
  }

  const scrollTop = historyList.value?.scrollTop;

  const button = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;

  const hadFocus = button !== null && document.activeElement === button;

  try {
    const storage = window.localStorage;

    const latest = loadDraftState(storage);

    const target = latest.drafts.find((draft: IDraft) => {
      return draft.id === id;
    });

    if (!target) {
      state.value = latest;
      message.value = "该文件已不在本地历史中。";

      return;
    }

    const next = saveDraftState(storage, {
      ...latest,
      activeId: id
    });

    // 只切换活动文件时不重建历史列表，避免移动端编辑器位置跳动。
    const historyChanged = next.drafts.length !== state.value.drafts.length ||
      next.drafts.some((draft: IDraft, index: number) => {
        const previous = state.value.drafts[index];

        return !previous || draft.id !== previous.id || draft.name !== previous.name ||
          draft.content !== previous.content || draft.createdAt !== previous.createdAt ||
          draft.updatedAt !== previous.updatedAt;
      });

    if (historyChanged) {
      state.value.drafts = next.drafts;
    }

    state.value.activeId = next.activeId;
    activate(target);
    saveError.value = "";
    message.value = "";
    void nextTick(() => {

      // 暂存可能改变更新时间和排序，恢复原列表位置与焦点，避免浏览器滚动整个页面。
      if (historyList.value && scrollTop !== undefined) {
        historyList.value.scrollTop = scrollTop;
      }

      if (hadFocus && button?.isConnected &&
          (document.activeElement === document.body || document.activeElement === null)) {
        button.focus({
          preventScroll: true
        });
      }
    });
  } catch (error) {
    reportError(error);
  }
}

/**
 * 记录目标文件并展开二次确认，默认聚焦取消按钮。
 * @param kind 需要确认的删除、清空或替换操作。
 * @param draft 操作对象，默认为正在编辑的文件。
 * @returns {void} 无返回值
 */
function requestConfirmation(kind: IConfirmation["kind"], draft = working.value): void {
  if (!draft) {
    return;
  }

  session.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  confirmation.value = {
    kind,
    id: draft.id,
    filename: getFilename(draft)
  };
  void nextTick(() => {
    return cancelButton.value?.focus();
  });
}

/**
 * 取消待确认的操作，原按钮已移除时将焦点退回名称输入框。
 * @returns {void} 无返回值
 */
function cancelConfirmation(): void {
  confirmation.value = null;
  void nextTick(() => {
    if (session.returnFocus?.isConnected) {
      session.returnFocus.focus();
    } else {
      nameInput.value?.focus();
    }
  });
}

/**
 * 从最新历史中删除目标文件，保留当前编辑，并在删除当前文件后切换至其他草稿。
 * @param id 已确认删除的文件标识。
 * @returns {void} 无返回值
 */
function deleteFile(id: string): void {
  const isCurrent = working.value?.id === id;

  // 不因删除其他文件而丢弃当前尚未保存的编辑；删除也可以在空间不足时释放配额。
  if (isCurrent) {
    cancelTimer();
  }

  try {
    const storage = window.localStorage;

    const latest = loadDraftState(storage);

    state.value = saveDraftState(storage, removeDraft(latest, id));

    if (isCurrent) {
      const next = state.value.drafts.find(draft => {
        return draft.id === state.value.activeId;
      });

      activate(next ?? createDraft());
    }

    saveError.value = "";
    message.value = "文件已删除。";

    if (!isCurrent) {
      persistCurrent();
    }

    void nextTick(() => {
      return nameInput.value?.focus();
    });
  } catch (error) {
    reportError(error);
  }
}

/**
 * 只执行用户确认的操作，文件已切换时不覆盖新的正文。
 * @returns {void} 无返回值
 */
function confirmAction(): void {
  const action = confirmation.value;

  confirmation.value = null;

  if (!action) {
    return;
  }

  if (action.kind === "delete") {
    deleteFile(action.id);

    return;
  }

  if (working.value?.id !== action.id) {
    return;
  }

  working.value.content = action.kind === "clear" ? "" : sample;
  persistCurrent(true);
  void nextTick(() => {
    return contentInput.value?.focus();
  });
}

/**
 * 正文非空时先请求确认，防止误触丢失内容。
 * @returns {void} 无返回值
 */
function clearContent(): void {
  if (working.value?.content) {
    requestConfirmation("clear");
  }
}

/**
 * 空文件直接写入示例，覆盖已有内容前请求确认。
 * @returns {void} 无返回值
 */
function fillSample(): void {
  if (!working.value) {
    return;
  }

  if (working.value.content) {
    requestConfirmation("sample");
  } else {
    working.value.content = sample;
  }
}

/**
 * 以当前编辑副本下载 Markdown，即使暂存失败也能导出内容。
 * @returns {void} 无返回值
 */
function exportMarkdown(): void {
  const draft = working.value;

  if (!draft) {
    return;
  }

  persistCurrent();
  const blob = new Blob([
    draft.content
  ], {
    type: "text/markdown;charset=utf-8"
  });

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;
  link.download = getFilename(draft);
  document.body.append(link);

  try {
    link.click();
    message.value = `已发起下载：${link.download}`;
  } finally {
    link.remove();
    setTimeout(() => {
      return URL.revokeObjectURL(url);
    }, 1000);
  }
}

watch(() => {
  return [
    working.value?.id,
    working.value?.name,
    working.value?.content
  ];
}, () => {
  cancelTimer();

  if (!ready.value) {
    return;
  }

  message.value = "";

  if (!dirty.value) {
    saveError.value = "";

    return;
  }

  session.saveTimer = setTimeout(() => {
    return persistCurrent();
  }, 800);
}, {
  flush: "sync"
});
watch(() => {
  return props.active;
}, active => {
  if (!active) {
    persistCurrent();
  }
});

/**
 * 页面转到后台时立即持久化尚未刷新的更改。
 * @returns {void} 无返回值
 */
function flushOnHide(): void {
  if (document.visibilityState === "hidden") {
    persistCurrent();
  }
}

/**
 * 页面关闭或进入浏览器往返缓存前尝试保存。
 * @returns {void} 无返回值
 */
function flushOnLeave(): void {
  persistCurrent();
}

/**
 * 仅在仍有修改且写入失败时触发浏览器离开提醒。
 * @param event 浏览器发出的关闭或刷新事件。
 * @returns {void} 无返回值
 */
function beforeUnload(event: BeforeUnloadEvent): void {
  if (!dirty.value || persistCurrent()) {
    return;
  }

  event.preventDefault();
  event.returnValue = "";
}

/**
 * 同步其他标签页对历史列表的变更，当前有未保存编辑时跳过同步。
 * @param event 同源页面修改或清空本地存储触发的事件。
 * @returns {void} 无返回值
 */
function onStorage(event: StorageEvent): void {

  if ((event.key !== DRAFT_STORAGE_KEY && event.key !== null) || dirty.value) {
    return;
  }

  try {
    const latest = loadDraftState(window.localStorage);

    const current = latest.drafts.find((draft: IDraft) => {
      return draft.id === working.value?.id;
    });

    const previous = storedDraft.value;

    state.value = latest;

    if (current) {
      activate(current);
    } else if (previous) {
      const next = latest.drafts.find((draft: IDraft) => {
        return draft.id === latest.activeId;
      });

      activate(next ?? createDraft());
    }

    saveError.value = "";
  } catch (error) {
    reportError(error);
  }
}

onMounted(() => {
  try {
    state.value = loadDraftState(window.localStorage);
    const previous = state.value.drafts.find(draft => {
      return draft.id === state.value.activeId;
    }) ?? state.value.drafts[0];

    activate(previous ?? createDraft());
  } catch (error) {
    activate(createDraft());
    reportError(error);
  }

  ready.value = true;
  window.addEventListener("pagehide", flushOnLeave);
  window.addEventListener("beforeunload", beforeUnload);
  window.addEventListener("storage", onStorage);
  document.addEventListener("visibilitychange", flushOnHide);
  session.previousRouteGuard = router.onBeforeRouteChange;

  session.routeGuard = async to => {
    // eslint-disable-next-line no-alert -- 暂存失败时即使工具已隐藏，也需要在路由离开前同步确认以免丢失编辑。
    if (dirty.value && !persistCurrent() && !window.confirm("当前 Markdown 暂存失败，离开将丢失尚未保存的编辑。确定离开吗？")) {
      return false;
    }

    return session.previousRouteGuard?.(to);
  };

  router.onBeforeRouteChange = session.routeGuard;
});
onBeforeUnmount(() => {
  persistCurrent();
  window.removeEventListener("pagehide", flushOnLeave);
  window.removeEventListener("beforeunload", beforeUnload);
  window.removeEventListener("storage", onStorage);
  document.removeEventListener("visibilitychange", flushOnHide);

  if (router.onBeforeRouteChange === session.routeGuard) {
    router.onBeforeRouteChange = session.previousRouteGuard;
  }
});
</script>

<template>
  <div
    class="markdown-workspace"
    :class="{ 'is-fullscreen': fullscreen }"
    @keydown.ctrl.s.prevent="manualSave"
    @keydown.meta.s.prevent="manualSave"
    @keydown.esc="confirmation && cancelConfirmation()"
  >
    <aside
      class="md-history"
      aria-labelledby="md-history-title"
    >
      <div class="md-history-header">
        <div class="md-history-heading">
          <UiIcon
            name="history"
            :size="18"
          />
          <h3 id="md-history-title">
            历史文件
          </h3>
          <span class="md-history-count">
            {{ state.drafts.length }}
          </span>
        </div>
        <button
          type="button"
          class="md-btn md-btn-new"
          :disabled="!ready || state.drafts.length >= MAX_DRAFTS"
          @click="newFile"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          新建
        </button>
        <button
          type="button"
          class="md-btn md-btn-toggle"
          :aria-expanded="historyOpen"
          aria-controls="md-history-content"
          @click="historyOpen = !historyOpen"
        >
          {{ historyOpen ? '收起' : '展开' }}
        </button>
      </div>
      <div
        id="md-history-content"
        class="md-history-content"
        :class="{ 'is-expanded': historyOpen }"
      >
        <label
          for="md-history-search"
          class="md-sr-only"
        >
          查找历史文件
        </label>
        <div class="md-history-search">
          <UiIcon
            name="search"
            :size="16"
          />
          <input
            id="md-history-search"
            v-model="query"
            type="search"
            placeholder="搜索文件名"
            autocomplete="off"
          />
        </div>
        <ul
          ref="historyList"
          class="md-history-list"
        >
          <li
            v-for="draft in visibleDrafts"
            :key="draft.id"
            class="md-history-item"
            :class="{ 'is-current': working?.id === draft.id }"
          >
            <button
              type="button"
              class="md-file-link"
              :aria-pressed="working?.id === draft.id"
              :title="draft.filename"
              @click="openFile(draft.id, $event)"
            >
              <UiIcon
                name="file"
                :size="18"
              />
              <span class="md-file-copy">
                <span class="md-file-name">
                  {{ draft.filename }}
                </span>
                <span class="md-file-time">
                  {{ draft.displayTime }}
                </span>
              </span>
            </button>
            <button
              type="button"
              class="md-delete"
              :aria-label="`删除 ${draft.filename}`"
              title="删除文件"
              @click="requestConfirmation('delete', draft)"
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
        <div
          v-if="visibleDrafts.length === 0"
          class="md-history-empty"
        >
          <UiIcon
            name="file"
            :size="26"
          />
          <p>{{ query.trim() ? '没有匹配的文件' : '暂无历史文件' }}</p>
          <span>{{ query.trim() ? '试试其他文件名。' : '输入正文后自动创建记录，也可以点击新建。' }}</span>
        </div>
        <p class="md-history-note">
          已保存 {{ state.drafts.length }} / {{ MAX_DRAFTS }} 份<span v-if="state.drafts.length >= MAX_DRAFTS">
            · 已达上限，请导出后删除不再需要的文件。
          </span>
        </p>
      </div>
    </aside>

    <div class="md-workspace-main">
      <div
        v-if="!ready || !working"
        class="md-loading"
        role="status"
      >
        正在读取本地文件…
      </div>
      <template v-else>
        <div class="md-file-toolbar">
          <label for="md-file-name">
            文件名
          </label>
          <input
            id="md-file-name"
            ref="nameInput"
            v-model="working.name"
            type="text"
            :maxlength="MAX_DRAFT_NAME_LENGTH"
            placeholder="未命名（可自定义）"
            autocomplete="off"
            aria-describedby="md-filename-preview"
          />
          <div
            class="md-save-status"
            :class="{ 'is-error': saveError, 'is-saved': !dirty && storedDraft && !saveError }"
            role="status"
          >
            <UiIcon
              :name="!dirty && storedDraft && !saveError ? 'check' : 'clock'"
              :size="16"
            />
            <span>{{ saveLabel }}</span>
          </div>
          <span
            id="md-filename-preview"
            class="md-filename-preview"
            :title="`导出文件名：${filename}`"
          >
            导出文件名：{{ filename }}
          </span>
        </div>
        <div
          v-if="confirmation"
          class="md-confirmation"
          role="group"
          aria-label="确认操作"
        >
          <p>{{ confirmationText }}</p>
          <div class="md-confirmation-actions">
            <button
              ref="cancelButton"
              type="button"
              class="md-btn"
              @click="cancelConfirmation"
            >
              取消
            </button>
            <button
              type="button"
              class="md-btn md-btn-danger"
              @click="confirmAction"
            >
              {{ confirmation.kind === 'delete' ? '确认删除' : confirmation.kind === 'clear' ? '确认清空' : '确认替换' }}
            </button>
          </div>
        </div>
        <div
          v-if="saveError"
          class="md-error"
          role="alert"
        >
          <strong>本地暂存失败</strong>
          <p>{{ saveError }} 当前内容仍可编辑、复制及导出，请先导出备份。</p>
        </div>
        <div class="md-editor-grid">
          <div class="md-editor-field">
            <div class="md-field-heading">
              <label for="tool-markdown-input">
                Markdown 原文
              </label>
              <span>{{ working.content.length.toLocaleString() }} / {{ MAX_MARKDOWN_LENGTH.toLocaleString() }}</span>
            </div>
            <textarea
              id="tool-markdown-input"
              ref="contentInput"
              v-model="working.content"
              :maxlength="MAX_MARKDOWN_LENGTH"
              class="markdown-editor"
              placeholder="输入 # 标题 开始编写"
              spellcheck="false"
            ></textarea>
          </div>
          <div class="md-editor-field">
            <div class="md-field-heading">
              <span class="md-field-label">
                实时预览
              </span><span class="md-live">
                实时
              </span>
            </div>
            <div
              class="toolbox-markdown-preview"
              aria-label="Markdown 实时预览"
            >
              <SafeMarkdown
                v-if="working.content.trim()"
                :markdown="working.content"
              />
              <p
                v-else
                class="md-preview-empty"
              >
                Markdown 渲染结果将显示在这里。
              </p>
            </div>
          </div>
        </div>
        <div class="md-controls">
          <button
            type="button"
            class="md-btn md-btn-primary"
            @click="exportMarkdown"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4" />
            </svg>
            导出 .md
          </button>
          <button
            type="button"
            class="md-btn"
            @click="manualSave"
          >
            立即暂存
          </button>
          <button
            type="button"
            class="md-btn"
            :disabled="!working.content"
            @click="emit('copy', working.content)"
          >
            复制 Markdown
          </button>
          <span class="md-spacer"></span>
          <button
            type="button"
            class="md-btn md-btn-ghost"
            @click="fillSample"
          >
            填入示例
          </button>
          <button
            type="button"
            class="md-btn md-btn-ghost"
            :disabled="!working.content"
            @click="clearContent"
          >
            清空正文
          </button>
        </div>
        <div class="md-workspace-feedback">
          <p
            class="md-workspace-hint"
            :class="{ 'is-obscured': message }"
            :aria-hidden="message ? true : undefined"
          >
            编辑后约 800ms 自动暂存，更换文件前会立即保存。导出保留 Markdown 原文，HTML 仅作为文本预览，图片和链接不会主动加载。
          </p>
          <p
            class="md-message"
            :class="{ 'has-message': message }"
            role="status"
            :title="message || undefined"
          >
            {{ message }}
          </p>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.markdown-workspace {
  display: grid;
  grid-template-columns: 216px minmax(0, 1fr);
  align-items: start;
  gap: 20px;
  min-width: 0;
}

.md-history {
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-radius-md, 12px);
  background: var(--tool-muted);
  min-width: 0;
}

.md-history-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  padding: 12px;
  gap: 8px;
}

.md-history-heading {
  display: flex;
  flex: 1 0 auto;
  align-items: center;
  min-width: 0;
  gap: 6px;
}

.md-history-heading > svg {
  flex: none;
  color: var(--vp-c-brand-1);
}

.md-history-heading h3 {
  font-size: 14px;
  font-weight: 650;
  white-space: nowrap;
}

.md-history-count {
  font-size: 12px;
  font-weight: 600;
  color: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}

.md-history-content {
  padding: 0 8px 12px;
}

.md-history-search {
  display: flex;
  align-items: center;
  margin: 0 4px 10px;
  padding: 0 var(--ms-form-padding, 12px);
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
  background: var(--tool-surface);
  min-height: var(--ms-form-height, 44px);
  color: var(--vp-c-text-2);
  gap: 8px;
}

.md-history-search > svg {
  flex: none;
}

.md-history-search input {
  width: 100%;
  min-width: 0;
  min-height: calc(var(--ms-form-height, 44px) - 2px);
  line-height: var(--ms-form-line-height, 20px);
  font-size: 14px;
  color: var(--vp-c-text-1);
}

.md-history-search:focus-within {
  border-color: var(--vp-c-brand-1);
  box-shadow: 0 0 0 2px var(--vp-c-brand-soft);
}

.md-history-search input:focus {
  outline: none;
}

.md-history-list {
  display: grid;
  margin: 0;
  padding: 0;
  max-height: 430px;
  overflow-y: auto;
  list-style: none;
  gap: 4px;
  scrollbar-width: thin;
  overflow-anchor: none;
}

.md-history-item {
  display: flex;
  align-items: center;
  border: 1px solid transparent;
  border-radius: 8px;
  min-width: 0;
  transition:
    background-color 150ms,
    border-color 150ms;
  gap: 0;
}

.md-history-item.is-current {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.md-history-item:hover {
  background: var(--vp-c-brand-soft);
}

.md-file-link {
  display: flex;
  flex: 1;
  align-items: center;
  padding: 10px 4px 10px 8px;
  border-radius: 7px;
  min-width: 0;
  min-height: 60px;
  cursor: pointer;
  text-align: left;
  gap: 7px;
}

.md-file-link > svg {
  flex: none;
  color: var(--vp-c-text-2);
}

.md-history-item.is-current .md-file-link > svg {
  color: var(--vp-c-brand-1);
}

.md-file-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.md-file-name {
  line-height: 1.5;
  font-size: 13px;
  font-weight: 550;
  color: var(--vp-c-text-1);
  overflow-wrap: anywhere;
}

.md-history-item.is-current .md-file-name {
  color: var(--vp-c-brand-1);
}

.md-file-time {
  line-height: 1.4;
  font-size: 12px;
  color: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}

.md-delete {
  display: grid;
  flex: none;
  border-radius: var(--ms-form-radius, 8px);
  width: var(--ms-form-height, 44px);
  min-height: var(--ms-form-height, 44px);
  cursor: pointer;
  color: var(--vp-c-text-2);
  place-items: center;
}

.md-delete:hover {
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
}

.md-history-empty {
  display: grid;
  padding: 22px 12px;
  line-height: 1.6;
  font-size: 12px;
  text-align: center;
  color: var(--vp-c-text-2);
  justify-items: center;
  gap: 6px;
}

.md-history-empty > svg {
  margin-bottom: 4px;
  color: var(--vp-c-brand-1);
}

.md-history-empty p {
  font-size: 13px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.md-history-note {
  padding: 10px 4px 0;
  line-height: 1.6;
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.md-workspace-main {
  display: grid;
  gap: 16px;
  min-width: 0;
}

/* 文件名和暂存状态共享同一网格行，标签与导出提示各占独立行，不依赖固定 margin 对齐。 */
.md-file-toolbar {
  display: grid;
  grid-template-areas: "label label" "name status" "preview preview";
  grid-template-columns: minmax(0, 1fr) minmax(180px, max-content);
  align-items: stretch;
  min-width: 0;
  gap: 6px 12px;
}

.md-file-toolbar > label {
  grid-area: label;
}

.md-file-toolbar > label,
.md-field-heading label,
.md-field-label {
  line-height: var(--ms-form-line-height, 20px);
  font-size: 14px;
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.md-file-toolbar > input {
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
  background: var(--tool-surface);
  width: 100%;
  min-width: 0;
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  font-size: 14px;
  color: var(--vp-c-text-1);
  grid-area: name;
}

.md-filename-preview {
  min-width: 0;
  line-height: 1.5;
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--vp-c-text-2);
  grid-area: preview;
}

.md-save-status {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
  background: var(--tool-muted);
  min-width: 0;
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  font-size: 13px;
  text-align: center;
  color: var(--vp-c-text-2);
  grid-area: status;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}

.md-save-status > svg {
  flex: none;
}

.md-save-status.is-saved {
  color: var(--vp-c-brand-1);
}

.md-save-status.is-error {
  border-color: transparent;
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
}

.md-editor-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  align-items: start;
}

.md-editor-field {
  display: grid;
  gap: 8px;
  min-width: 0;
}

.md-field-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  min-height: var(--ms-form-compact-height, 32px);
  line-height: var(--ms-form-line-height, 20px);
  gap: 8px;
}

.md-field-heading > span:not(.md-field-label) {
  font-size: 12px;
  color: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}

.md-field-heading > span.md-live {
  color: var(--vp-c-brand-1);
}

.markdown-editor,
.toolbox-markdown-preview {
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 420px;
  min-height: 420px;
  overflow: auto;
  color: var(--vp-c-text-1);
}

.markdown-editor {
  display: block;
  padding: 14px;
  background: var(--tool-surface);
  line-height: 1.75;
  font-family: var(--vp-font-family-mono);
  font-size: 14px;
  resize: vertical;
}

.toolbox-markdown-preview {
  padding: 14px;
  background: var(--tool-muted);
}

.md-preview-empty {
  padding: 8px;
  line-height: 1.7;
  font-size: 13px;
  text-align: center;
  color: var(--vp-c-text-2);
}

.md-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.md-spacer {
  flex: 1;
}

.md-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--tool-surface);
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--vp-c-text-1);
  transition:
    color 150ms,
    background-color 150ms,
    border-color 150ms;
  gap: 8px;
}

.md-btn > svg {
  flex: none;
}

.md-btn:hover:not(:disabled) {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.md-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.md-btn-primary {
  border-color: transparent;
  background: var(--vp-button-brand-bg);
  color: var(--vp-button-brand-text);
}

.md-btn-primary:hover:not(:disabled) {
  border-color: transparent;
  background: var(--vp-button-brand-hover-bg);
  color: var(--vp-button-brand-hover-text);
}

.md-btn-new {
  padding-inline: 8px;
  color: var(--vp-c-brand-1);
}

.md-btn-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--vp-c-text-2);
}

.md-btn-toggle {
  display: none;
}

.md-btn-danger {
  border-color: var(--vp-c-danger-1);
  color: var(--vp-c-danger-1);
}

.md-btn-danger:hover:not(:disabled) {
  border-color: var(--vp-c-danger-1);
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
}

.markdown-workspace :is(button, textarea, input):focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.markdown-workspace .md-history-search input:focus-visible {
  outline: none;
}

.md-confirmation,
.md-error {
  padding: 12px;
  border: 1px solid var(--vp-c-danger-1);
  border-radius: 8px;
  background: var(--vp-c-danger-soft);
  line-height: 1.7;
  font-size: 13px;
  color: var(--vp-c-text-1);
  overflow-wrap: anywhere;
}

.md-confirmation {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.md-confirmation p {
  flex: 1 1 200px;
}

.md-confirmation-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.md-error strong {
  font-weight: 650;
  color: var(--vp-c-danger-1);
}

/* Keep success feedback and the normal hint in the same reserved row. Clearing
   feedback on a file switch must not shrink the page or clamp its scrollY. */
.md-workspace-feedback {
  display: grid;
  align-items: start;
  min-width: 0;
  min-height: 32px;
}

.md-workspace-feedback > p {
  margin: 0;
  min-width: 0;
  grid-area: 1 / 1;
}

.md-workspace-hint.is-obscured {
  visibility: hidden;
}

.md-message {
  padding: 6px 10px;
  border-radius: 8px;
  line-height: 20px;
  overflow: hidden;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--vp-c-brand-1);
}

.md-message.has-message {
  background: var(--vp-c-brand-soft);
}

.md-loading,
.md-workspace-hint {
  line-height: 1.7;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.md-sr-only {
  position: absolute;
  padding: 0;
  width: 1px;
  height: 1px;
  overflow: hidden;
  white-space: nowrap;
  clip-path: inset(50%);
}

.toolbox-markdown-preview :deep(.tool-markdown-content) {
  line-height: 1.75;
  font-size: 14px;
  overflow-wrap: anywhere;
}

.toolbox-markdown-preview :deep(.tool-markdown-content > :first-child) {
  margin-top: 0;
}

.toolbox-markdown-preview :deep(p),
.toolbox-markdown-preview :deep(blockquote),
.toolbox-markdown-preview :deep(ul),
.toolbox-markdown-preview :deep(ol),
.toolbox-markdown-preview :deep(pre) {
  margin: 10px 0;
}

.toolbox-markdown-preview :deep(.tool-md-heading) {
  margin: 20px 0 10px;
  line-height: 1.4;
  font-size: 16px;
  font-weight: 650;
}

.toolbox-markdown-preview :deep([data-depth="1"]) {
  font-size: 24px;
}

.toolbox-markdown-preview :deep([data-depth="2"]) {
  font-size: 20px;
}

.toolbox-markdown-preview :deep(ul),
.toolbox-markdown-preview :deep(ol) {
  padding-left: 24px;
}

.toolbox-markdown-preview :deep(ul) {
  list-style: disc;
}

.toolbox-markdown-preview :deep(ol) {
  list-style: decimal;
}

.toolbox-markdown-preview :deep(blockquote) {
  padding: 4px 12px;
  border-left: 3px solid var(--vp-c-brand-1);
  color: var(--vp-c-text-2);
}

.toolbox-markdown-preview :deep(hr) {
  margin: 18px 0;
  border: 0;
  border-top: 1px solid var(--tool-border);
}

.toolbox-markdown-preview :deep(pre) {
  padding: 12px;
  border: 1px solid var(--tool-border);
  border-radius: 6px;
  background: var(--tool-surface);
  overflow: auto;
  white-space: pre;
}

.toolbox-markdown-preview :deep(code) {
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
}

.toolbox-markdown-preview :deep(:not(pre) > code) {
  padding: 2px 5px;
  border-radius: 3px;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.toolbox-markdown-preview :deep(.tool-md-link) {
  text-decoration: underline dotted;
  color: var(--vp-c-brand-1);
}

.toolbox-markdown-preview :deep(.tool-md-image) {
  font-style: italic;
  color: var(--vp-c-text-2);
}

.toolbox-markdown-preview :deep(.tool-md-table) {
  max-width: 100%;
  overflow-x: auto;
}

.toolbox-markdown-preview :deep(table) {
  margin: 10px 0;
  border-collapse: collapse;
  width: 100%;
}

.toolbox-markdown-preview :deep(td),
.toolbox-markdown-preview :deep(th) {
  padding: 7px 10px;
  border: 1px solid var(--tool-border);
  text-align: left;
}

.toolbox-markdown-preview :deep(th) {
  background: var(--tool-surface);
  font-weight: 600;
}

/* Let the edit and preview panes occupy the extra vertical space while keeping
   the same editor instance, filename, history and save controls. */
.markdown-workspace.is-fullscreen {
  flex: 1 1 auto;
  align-items: stretch;
  min-height: 0;
}

.markdown-workspace.is-fullscreen .md-workspace-main {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.markdown-workspace.is-fullscreen .md-editor-grid {
  flex: 1 1 auto;
  align-items: stretch;
  min-height: 280px;
}

.markdown-workspace.is-fullscreen .md-editor-field {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.markdown-workspace.is-fullscreen :is(.markdown-editor, .toolbox-markdown-preview) {
  flex: 1 1 auto;
  height: auto;
  min-height: 240px;
}

.markdown-workspace.is-fullscreen .markdown-editor {
  resize: none;
}

@media (min-width: 1024px) {
  .markdown-workspace.is-fullscreen .md-history {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .markdown-workspace.is-fullscreen .md-history-content {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .markdown-workspace.is-fullscreen .md-history-list {
    flex: 1 1 auto;
    align-content: start;
    min-height: 0;
    max-height: none;
  }
}

@media (max-width: 1023px) {
  .markdown-workspace {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }

  .markdown-workspace.is-fullscreen {
    grid-template-rows: auto minmax(0, 1fr);
  }

  .md-btn-toggle {
    display: inline-flex;
  }

  .md-history-content:not(.is-expanded) {
    display: none;
  }

  .md-history-list {
    max-height: 240px;
  }
}

@media (max-width: 640px) {
  .md-editor-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .md-file-toolbar {
    grid-template-areas: "label" "name" "status" "preview";
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .md-save-status {
    justify-self: start;
    max-width: 100%;
  }

  .markdown-editor,
  .toolbox-markdown-preview {
    height: 315px;
    min-height: 315px;
  }

  .markdown-workspace.is-fullscreen .md-editor-grid {
    flex: none;
  }

  .markdown-workspace.is-fullscreen :is(.markdown-editor, .toolbox-markdown-preview) {
    flex: none;
    height: clamp(315px, 48dvh, 500px);
    min-height: 315px;
  }

  .md-file-toolbar > input,
  .markdown-editor,
  .md-history-search input {
    font-size: 16px;
  }

  .md-btn-new,
  .md-delete {
    min-width: var(--ms-form-height, 44px);
  }

  .md-spacer {
    display: none;
  }
}

@media (pointer: coarse) {
  .md-btn-new,
  .md-delete {
    min-width: var(--ms-form-height, 44px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .md-history-item,
  .md-btn {
    transition: none;
  }
}
</style>
