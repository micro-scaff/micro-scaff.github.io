<script setup lang="ts">
import type { AttachmentFile, AttachmentNode } from "./attachment-tree";

defineProps<{ nodes: AttachmentNode[]; selected?: string }>();
const emit = defineEmits<{ select: [file: AttachmentFile] }>();
// 每一层只展示文件名，完整路径用于唯一标识、选中状态和悬浮提示。
const filename = (path: string) => path.split("/").pop();
</script>

<template>
  <!-- 使用原生 details 和 button，使目录折叠与文件选择可通过键盘操作。 -->
  <ul class="attachment-tree">
    <li v-for="node in nodes" :key="node.path">
      <details v-if="node.kind === 'directory'" open>
        <summary :title="node.path">{{ filename(node.path) }}/</summary>
        <!-- 递归渲染子目录，将最内层的选择事件逐级传回预览组件。 -->
        <AttachmentTree :nodes="node.children" :selected="selected" @select="emit('select', $event)" />
      </details>
      <button
        v-else
        type="button"
        :class="{ 'is-selected': selected === node.path }"
        :aria-current="selected === node.path ? 'true' : undefined"
        :title="node.path"
        @click="emit('select', node)"
      >{{ filename(node.path) }}</button>
    </li>
  </ul>
</template>

<style scoped>
.attachment-tree {
  list-style: none;
  padding: 0;
  margin: 0;
}
.attachment-tree .attachment-tree {
  padding-left: 12px;
  margin-left: 4px;
  border-left: 1px solid var(--ms-border);
}
.attachment-tree summary, .attachment-tree button {
  width: 100%;
  min-height: 36px;
  padding: 7px 10px;
  border-radius: var(--ms-radius-sm);
  text-align: left;
  font-size: 13px;
  line-height: 1.5;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.attachment-tree summary:hover, .attachment-tree button:hover {
  background: var(--vp-c-brand-soft);
}
.attachment-tree button.is-selected {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
  font-weight: 600;
}
.attachment-tree button:focus-visible, .attachment-tree summary:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
}
/* 触屏使用更大的点击区域，长文件名允许折行。 */
@media (max-width: 640px) {
  .attachment-tree summary, .attachment-tree button {
    min-height: 44px;
    padding: 10px 8px;
    font-size: 14px;
  }
}
</style>
