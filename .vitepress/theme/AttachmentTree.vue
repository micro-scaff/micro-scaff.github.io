<script setup lang="ts">

/** 递归渲染附件目录，选择文件时逐级通知预览面板。 */
import type {
  AttachmentFile,
  AttachmentNode
} from "./attachment-tree";
import UiIcon from "./UiIcon.vue";

defineProps<{
  nodes: AttachmentNode[];
  selected?: string;
}>();
const emit = defineEmits<{ select: [file: AttachmentFile] }>();

/**
 * 从构建生成的相对路径中提取当前层显示名称。
 * @param path 目录或文件的相对路径。
 * @returns 路径末段，完整路径仍用于选中和提示。
 */
const filename = (path: string): string | undefined => {
  return path.split("/").pop();
};
</script>

<template>
  <!--
 使用原生 details 和 button，使目录折叠与文件选择可通过键盘操作。
-->
  <ul class="attachment-tree">
    <li
      v-for="node in nodes"
      :key="node.path"
    >
      <details
        v-if="node.kind === 'directory'"
        open
      >
        <summary :title="node.path">
          <svg
            class="attachment-tree__chevron"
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
            <path d="m9 18 6-6-6-6" />
          </svg>
          <span>{{ filename(node.path) }}/</span>
        </summary>
        <!--
 递归渲染子目录，将最内层的选择事件逐级传回预览组件。
-->
        <AttachmentTree
          v-if="node.children.length > 0"
          :nodes="node.children"
          :selected="selected"
          @select="emit('select', $event)"
        />
        <p
          v-else
          class="attachment-tree__empty"
        >
          空目录
        </p>
      </details>
      <button
        v-else
        type="button"
        :class="{ 'is-selected': selected === node.path }"
        :aria-current="selected === node.path ? 'true' : undefined"
        :title="node.path"
        @click="emit('select', node)"
      >
        <UiIcon
          name="file"
          :size="16"
        />
        <span>{{ filename(node.path) }}</span>
      </button>
    </li>
  </ul>
</template>

<style scoped>
.attachment-tree {
  margin: 0;
  padding: 0;
  list-style: none;
}

.attachment-tree .attachment-tree {
  margin-left: 4px;
  padding-left: 12px;
  border-left: 1px solid var(--ms-border);
}

.attachment-tree summary,
.attachment-tree button {
  display: flex;
  align-items: center;
  padding: 6px 8px;
  border-radius: var(--ms-form-radius, 8px);
  width: 100%;
  min-width: 0;
  min-height: var(--ms-form-compact-height, 32px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 13px;
  text-align: left;
  gap: 8px;
}

.attachment-tree summary {
  list-style: none;
}

.attachment-tree summary::-webkit-details-marker {
  display: none;
}

.attachment-tree :is(summary, button) svg {
  flex: none;
  color: var(--vp-c-text-2);
}

.attachment-tree :is(summary, button) span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.attachment-tree details[open] > summary .attachment-tree__chevron {
  transform: rotate(90deg);
}

.attachment-tree__empty {
  margin: 2px 0 6px 32px;
  font-size: 12px;
  color: var(--vp-c-text-2);
  overflow-wrap: anywhere;
}

.attachment-tree summary:hover,
.attachment-tree button:hover {
  background: var(--vp-c-brand-soft);
}

.attachment-tree button.is-selected {
  background: var(--vp-c-brand-soft);
  font-weight: 600;
  color: var(--vp-c-brand-1);
}

.attachment-tree button.is-selected svg {
  color: currentcolor;
}

.attachment-tree button:focus-visible,
.attachment-tree summary:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
}

/* 触屏使用更大的点击区域，长文件名允许折行。 */
@media (max-width: 640px) {
  .attachment-tree summary,
  .attachment-tree button {
    padding: 10px 8px;
    min-height: var(--ms-form-height, 44px);
    font-size: 14px;
  }
}
</style>
