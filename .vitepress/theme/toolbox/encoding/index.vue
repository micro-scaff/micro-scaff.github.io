<script setup lang="ts">

/** 在编码转换与 URL 参数编辑之间切换，独立保留两个子工具的输入。 */
import {
  ref,
  watch
} from "vue";

import EditorPair from "../components/EditorPair.vue";
import {
  useToolFeedback
} from "../composables/useToolFeedback.ts";
import type {
  TEncodingToolId
} from "../utils/tool-route.ts";
import UrlQueryWorkspace from "./components/UrlQueryWorkspace.vue";
import {
  MAX_ENCODED_TEXT_LENGTH,
  transformEncoding
} from "./utils/encoding.ts";
import type {
  TEncodingMode,
  TEncodingDirection
} from "./utils/encoding.ts";

const props = defineProps<{ subtool: TEncodingToolId }>();

const emit = defineEmits<{ change: [id: TEncodingToolId] }>();

const {
  show, fail, resetFeedback, copyText
} = useToolFeedback();

const urlVisited = ref(props.subtool === "url");

watch(() => {
  return props.subtool;
}, id => {
  if (id === "url") {
    urlVisited.value = true;
  }
});

const encodingMode = ref<TEncodingMode>("url");

const encodingInput = ref("");

const encodingOutput = ref("");

/**
 * 按当前编码格式转换输入内容。
 * @param direction 编码或解码。
 * @returns {void} 无返回值
 */
function runEncoding(direction: TEncodingDirection): void {
  resetFeedback();

  try {
    encodingOutput.value = transformEncoding(encodingInput.value, encodingMode.value, direction);
    show("success", direction === "encode" ? "编码完成。" : "解码完成。");
  } catch (error) {
    encodingOutput.value = "";
    fail(error);
  }
}

/**
 * 清空编解码输入、输出和提示。
 * @returns {void} 无返回值
 */
function clearEncoding(): void {
  encodingInput.value = "";
  encodingOutput.value = "";
  resetFeedback();
}

/**
 * 填入包含中文的编解码示例。
 * @returns {void} 无返回值
 */
function sampleEncoding(): void {
  clearEncoding();
  encodingInput.value = "Micro Scaff · 学习笔记";
}

/**
 * 将转换结果移入输入框，方便执行反向转换。
 * @returns {void} 无返回值
 */
function reuseEncodingOutput(): void {
  encodingInput.value = encodingOutput.value;
  encodingOutput.value = "";
  resetFeedback();
}

watch(encodingMode, () => {
  encodingOutput.value = "";
  resetFeedback();
});
</script>

<template>
  <div class="encoding-workspace">
    <div
      class="toolbox-subtabs"
      role="group"
      aria-label="编码与 URL 子工具"
    >
      <button
        type="button"
        :aria-pressed="subtool === 'encode'"
        @click="emit('change', 'encode')"
      >
        编码转换
      </button>
      <button
        type="button"
        :aria-pressed="subtool === 'url'"
        @click="emit('change', 'url')"
      >
        URL 参数解析
      </button>
    </div>
    <template v-if="subtool === 'encode'">
      <fieldset class="toolbox-choice-row">
        <legend>编码类型</legend><label><input
          v-model="encodingMode"
          type="radio"
          value="url"
          name="tool-encoding"
        /> URL 百分号编码</label><label><input
          v-model="encodingMode"
          type="radio"
          value="base64"
          name="tool-encoding"
        /> Base64（UTF-8）</label>
      </fieldset>
      <EditorPair
        v-model="encodingInput"
        input-id="tool-encoding-input"
        output-id="tool-encoding-result"
        input-label="输入内容"
        placeholder="输入文本或待解码内容"
        :max-length="MAX_ENCODED_TEXT_LENGTH"
        :output="encodingOutput"
      />
      <div class="toolbox-controls">
        <button
          type="button"
          class="toolbox-btn primary"
          @click="runEncoding('encode')"
        >
          编码
        </button><button
          type="button"
          class="toolbox-btn"
          @click="runEncoding('decode')"
        >
          解码
        </button><button
          type="button"
          class="toolbox-btn"
          :disabled="!encodingOutput"
          @click="reuseEncodingOutput"
        >
          将结果作为输入
        </button><span class="toolbox-spacer"></span><button
          type="button"
          class="toolbox-btn ghost"
          @click="sampleEncoding"
        >
          填入示例
        </button><button
          type="button"
          class="toolbox-btn ghost"
          @click="clearEncoding"
        >
          清空
        </button>
      </div>
      <p class="toolbox-hint">
        {{ encodingMode === 'url' ? '按 URL 组件编码规则转换文本；解码时“+”保留为加号，需要解码的空格应为 %20。' : '使用标准 Base64 与 UTF-8，支持中文和其他 Unicode 字符。编码不是加密。' }} 原文最多 100,000 字符，解码输入最多 900,000 字符。
      </p>
    </template>
    <UrlQueryWorkspace
      v-if="urlVisited"
      v-show="subtool === 'url'"
      @copy="copyText"
    />
  </div>
</template>

<style scoped>
.toolbox-subtabs {
  display: inline-flex;
  margin-bottom: 18px;
  padding: 4px;
  border: 1px solid var(--tool-border);
  border-radius: 10px;
  background: var(--tool-muted);
  max-width: 100%;
  gap: 4px;
}

.toolbox-subtabs button {
  padding: 8px 16px;
  border: 1px solid transparent;
  border-radius: 6px;
  min-height: var(--ms-form-height);
  line-height: var(--ms-form-line-height);
  cursor: pointer;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--vp-c-text-2);
  transition:
    background-color 150ms,
    color 150ms,
    border-color 150ms;
}

.toolbox-subtabs button:hover {
  color: var(--vp-c-brand-1);
}

.toolbox-subtabs button[aria-pressed="true"] {
  border-color: var(--tool-border);
  background: var(--tool-surface);
  color: var(--vp-c-brand-1);
}

.toolbox-subtabs button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

@media (max-width: 640px) {
  .toolbox-subtabs {
    display: flex;
  }

  .toolbox-subtabs button {
    flex: 1;
    padding-inline: 8px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .toolbox-subtabs button {
    transition: none;
  }
}
</style>
