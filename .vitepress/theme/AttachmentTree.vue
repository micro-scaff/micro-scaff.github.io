<script setup lang="ts">
import type { AttachmentFile, AttachmentNode } from "./attachment-tree";

defineProps<{ nodes: AttachmentNode[]; selected?: string }>();
const emit = defineEmits<{ select: [file: AttachmentFile] }>();
const filename = (path: string) => path.split("/").pop();
</script>

<template>
  <!-- 使用原生 details 和 button，使目录折叠与文件选择可通过键盘操作。 -->
  <ul class="attachment-tree">
    <li v-for="node in nodes" :key="node.path">
      <details v-if="node.kind === 'directory'" open>
        <summary :title="node.path">{{ filename(node.path) }}/</summary>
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
.attachment-tree { list-style: none; padding: 0; margin: 0; }
.attachment-tree .attachment-tree { padding-left: 16px; }
.attachment-tree summary, .attachment-tree button {
  width: 100%; padding: 7px 8px; border-radius: 4px; text-align: left;
  font-size: 13px; line-height: 1.5; cursor: pointer; overflow-wrap: anywhere;
}
.attachment-tree summary:hover, .attachment-tree button:hover { background: var(--vp-c-default-soft); }
.attachment-tree button.is-selected { background: var(--vp-c-brand-soft); color: var(--vp-c-brand-1); }
.attachment-tree button:focus-visible, .attachment-tree summary:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: -2px; }
</style>
