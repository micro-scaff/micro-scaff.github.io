<script setup lang="ts">

/** 统一展示日期和颜色工具的转换结果，支持逐行复制。 */
import {
  useToolFeedback
} from "../composables/useToolFeedback.ts";

interface IResultField {
  label: string;
  value: string;
}

defineProps<{
  fields: IResultField[];
  empty: string;
}>();

const {
  copyText
} = useToolFeedback();
</script>

<template>
  <div class="toolbox-result-list">
    <div
      v-for="field in fields"
      :key="field.label"
      class="toolbox-result-row"
    >
      <div>
        <span>{{ field.label }}</span>
        <code>{{ field.value }}</code>
      </div>
      <button
        type="button"
        class="toolbox-btn small"
        :aria-label="`复制${field.label}`"
        @click="copyText(field.value)"
      >
        复制
      </button>
    </div>
    <p
      v-if="fields.length === 0"
      class="toolbox-empty"
    >
      {{ empty }}
    </p>
  </div>
</template>

<style scoped>
.toolbox-result-list {
  display: flex;
  flex-direction: column;
  margin-top: 16px;
  border: 1px solid var(--tool-border);
  border-radius: 8px;
  min-width: 0;
  overflow: hidden;
}

.toolbox-result-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  background: var(--tool-muted);
}

.toolbox-result-row + .toolbox-result-row {
  border-top: 1px solid var(--tool-border);
}

.toolbox-result-row > div {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 4px;
}

.toolbox-result-row span {
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.toolbox-result-row code {
  font-family: var(--vp-font-family-mono);
  font-size: 14px;
  color: var(--vp-c-text-1);
  overflow-wrap: anywhere;
}
</style>
