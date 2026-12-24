<script setup lang="ts">

/** JSON 工作区负责格式化、压缩和校验，操作失败时清空旧结果。 */
import {
  ref
} from "vue";

import EditorPair from "../components/EditorPair.vue";
import {
  useToolFeedback
} from "../composables/useToolFeedback.ts";
import {
  MAX_TEXT_LENGTH
} from "../utils/text.ts";
import {
  transformJson
} from "./utils/json.ts";
import type {
  TJsonAction
} from "./utils/json.ts";

defineProps<{ fullscreen: boolean }>();

const {
  show, fail, resetFeedback
} = useToolFeedback();

const jsonInput = ref("");

const jsonOutput = ref("");

/**
 * 按选择的操作处理 JSON 内容并显示结果。
 * @param action 格式化、压缩或校验。
 * @returns {void} 无返回值
 */
function runJson(action: TJsonAction): void {
  resetFeedback();

  try {
    jsonOutput.value = transformJson(jsonInput.value, action);
    show("success", action === "validate" ? "JSON 语法正确。" : (action === "format" ? "格式化完成。" : "压缩完成。"));
  } catch (error) {
    jsonOutput.value = "";
    fail(error);
  }
}

/**
 * 清空输入、输出和提示。
 * @returns {void} 无返回值
 */
function clearJson(): void {
  jsonInput.value = "";
  jsonOutput.value = "";
  resetFeedback();
}

/**
 * 填入用于演示格式化的 JSON 对象。
 * @returns {void} 无返回值
 */
function sampleJson(): void {
  clearJson();
  jsonInput.value = "{\"name\":\"Micro Scaff\",\"tags\":[\"Vue\",\"VitePress\"],\"published\":true}";
}
</script>

<template>
  <div
    class="json-workspace"
    :class="{ 'is-fullscreen': fullscreen }"
  >
    <EditorPair
      v-model="jsonInput"
      input-id="tool-json-input"
      output-id="tool-json-output"
      input-label="输入 JSON"
      placeholder="例如 {&quot;name&quot;: &quot;Micro Scaff&quot;}"
      :max-length="MAX_TEXT_LENGTH"
      :output="jsonOutput"
    />
    <div class="toolbox-controls">
      <button
        type="button"
        class="toolbox-btn primary"
        @click="runJson('format')"
      >
        格式化
      </button>
      <button
        type="button"
        class="toolbox-btn"
        @click="runJson('compress')"
      >
        压缩
      </button>
      <button
        type="button"
        class="toolbox-btn"
        @click="runJson('validate')"
      >
        语法校验
      </button>
      <span class="toolbox-spacer"></span>
      <button
        type="button"
        class="toolbox-btn ghost"
        @click="sampleJson"
      >
        填入示例
      </button>
      <button
        type="button"
        class="toolbox-btn ghost"
        @click="clearJson"
      >
        清空
      </button>
    </div>
    <p class="toolbox-hint">
      使用标准 JavaScript JSON 解析；超出安全整数范围的数字可能失去精度，格式化前请将精确的大整数写为字符串。
    </p>
  </div>
</template>

<style scoped>
.json-workspace.is-fullscreen {
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
}

.json-workspace.is-fullscreen .toolbox-edit-grid {
  flex: 1 1 auto;
  align-items: stretch;
  min-height: 280px;
}

.json-workspace.is-fullscreen :deep(.toolbox-field) {
  min-height: 0;
}

.json-workspace.is-fullscreen :deep(.toolbox-editor) {
  flex: 1 1 auto;
  height: auto;
  min-height: 240px;
  resize: none;
}

@media (max-width: 640px) {
  .json-workspace.is-fullscreen .toolbox-edit-grid {
    flex: none;
  }

  .json-workspace.is-fullscreen :deep(.toolbox-editor) {
    flex: none;
    height: clamp(260px, 48dvh, 500px);
    min-height: 260px;
  }
}
</style>
