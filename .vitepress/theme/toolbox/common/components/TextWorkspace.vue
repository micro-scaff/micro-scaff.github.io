<script setup lang="ts">

/**
 * 文本规则编辑器：原文和处理结果分别保存，处理过程不会覆盖输入。
 * 记录生成结果时的原文与规则签名；任一变化都将结果标记为待更新，防止误复制旧结果。
 */
import {
  computed,
  ref
} from "vue";

import UiSelect from "../../../UiSelect.vue";
import {
  MAX_TEXT_LENGTH
} from "../../utils/text.ts";
import type {
  ITextRules
} from "../utils/text-tools.ts";
import {
  countText,
  defaultTextRules,
  processText,
  MAX_TEXT_SEPARATOR_LENGTH
} from "../utils/text-tools.ts";

withDefaults(defineProps<{ fullscreen?: boolean }>(), {
  fullscreen: false
});
const emit = defineEmits<{ copy: [value: string] }>();

const sortOptions = [
  {
    value: "none",
    label: "保持原顺序"
  },
  {
    value: "asc",
    label: "升序排列"
  },
  {
    value: "desc",
    label: "降序排列"
  }
] as const;

const letterCaseOptions = [
  {
    value: "none",
    label: "保持原样"
  },
  {
    value: "upper",
    label: "转为大写"
  },
  {
    value: "lower",
    label: "转为小写"
  }
] as const;

const separatorOptions = [
  {
    value: "newline",
    label: "换行"
  },
  {
    value: "comma",
    label: "逗号 (,)"
  },
  {
    value: "semicolon",
    label: "分号 (;)"
  },
  {
    value: "tab",
    label: "制表符 (Tab)"
  },
  {
    value: "space",
    label: "空格"
  },
  {
    value: "custom",
    label: "自定义"
  }
] as const;

type TSeparator = typeof separatorOptions[number]["value"];
const separators: Record<Exclude<TSeparator, "custom">, string> = {
  newline: "\n",
  comma: ",",
  semicolon: ";",
  tab: "\t",
  space: " "
};

const source = ref("");

const trim = ref(false);

const removeEmpty = ref(false);

const deduplicate = ref(false);

const sort = ref<ITextRules["sort"]>("none");

const letterCase = ref<ITextRules["letterCase"]>("none");

const splitBy = ref<TSeparator>("newline");

const joinBy = ref<TSeparator>("newline");

const customSplit = ref("");

const customJoin = ref("");

const result = ref<ReturnType<typeof processText> | null>(null);

const resultSource = ref("");

const resultRules = ref("");

const processError = ref("");

const sourceStats = computed(() => {
  return countText(source.value);
});

const resultStats = computed(() => {
  return countText(result.value?.value ?? "");
});

const sourceTooLong = computed(() => {
  return source.value.length > MAX_TEXT_LENGTH;
});

const rules = computed(() => {
  return {
    ...defaultTextRules(),
    trim: trim.value,
    removeEmpty: removeEmpty.value,
    deduplicate: deduplicate.value,
    sort: sort.value,
    letterCase: letterCase.value,
    splitBy: splitBy.value === "custom" ? customSplit.value : separators[splitBy.value],
    joinBy: joinBy.value === "custom" ? customJoin.value : separators[joinBy.value]
  };
});

const rulesSignature = computed(() => {
  return JSON.stringify(rules.value);
});

const stale = computed(() => {
  return result.value !== null && (source.value !== resultSource.value || resultRules.value !== rulesSignature.value);
});

const validResult = computed(() => {
  return result.value !== null && !stale.value && !processError.value;
});

const displayError = computed(() => {
  return (sourceTooLong.value ? `输入内容不能超过 ${MAX_TEXT_LENGTH.toLocaleString("zh-CN")} 个 UTF-16 单元，请缩短文本后重试。` : processError.value);
});

/**
 * 按本地千分位展示原文和结果的计数。
 * @param value 待展示的字符数、行数或字节数。
 * @returns 带千分位的非负整数。
 */
function format(value: number): string {
  return value.toLocaleString("zh-CN");
}

/**
 * 仅在处理成功后保存原文和规则快照，失败时禁用旧结果的复制。
 * @returns {void} 无返回值
 */
function transform(): void {
  processError.value = "";

  try {
    result.value = processText(source.value, rules.value);
    resultSource.value = source.value;
    resultRules.value = rulesSignature.value;
  } catch (error) {
    processError.value = error instanceof Error ? error.message : "文本处理失败，请检查输入。";
  }
}

/**
 * 恢复默认文本处理规则，保留原文以便重新处理。
 * @returns {void} 无返回值
 */
function resetRules(): void {
  trim.value = false;
  removeEmpty.value = false;
  deduplicate.value = false;
  sort.value = "none";
  letterCase.value = "none";
  splitBy.value = "newline";
  joinBy.value = "newline";
  customSplit.value = "";
  customJoin.value = "";
  processError.value = "";
}

/**
 * 加载包含空行和重复项的示例并根据预设规则处理。
 * @returns {void} 无返回值
 */
function sample(): void {
  resetRules();
  source.value = " Vue\nReact\nVue\n\n TypeScript  \nReact\nJavaScript";
  trim.value = true;
  removeEmpty.value = true;
  deduplicate.value = true;
  transform();
}

/**
 * 清空原文、处理记录和错误提示，保留当前规则。
 * @returns {void} 无返回值
 */
function clear(): void {
  source.value = "";
  result.value = null;
  resultSource.value = "";
  resultRules.value = "";
  processError.value = "";
}

/**
 * 仅在原文和规则均未变化时复制处理结果。
 * @returns {void} 无返回值
 */
function copyResult(): void {
  if (validResult.value && result.value?.value) {
    emit("copy", result.value.value);
  }
}
</script>

<template>
  <form
    class="text-workspace"
    :class="{ 'is-fullscreen': fullscreen }"
    @submit.prevent="transform"
    @input="processError = ''"
    @change="processError = ''"
  >
    <section
      class="text-rules"
      aria-labelledby="text-rules-heading"
    >
      <div class="text-rules-heading">
        <h3 id="text-rules-heading">
          处理规则
        </h3>
        <button
          class="text-btn ghost"
          type="button"
          @click="resetRules"
        >
          重置规则
        </button>
      </div>
      <div class="text-options">
        <label
          class="text-check"
          :class="{ selected: trim }"
        >
          <input
            v-model="trim"
            type="checkbox"
          /> 去除首尾空白
        </label>
        <label
          class="text-check"
          :class="{ selected: removeEmpty }"
        >
          <input
            v-model="removeEmpty"
            type="checkbox"
          /> 删除空行
        </label>
        <label
          class="text-check"
          :class="{ selected: deduplicate }"
        >
          <input
            v-model="deduplicate"
            type="checkbox"
          /> 去重（保留顺序）
        </label>
      </div>
      <div class="text-rule-grid">
        <div class="text-field">
          <label for="text-sort">
            排序方式
          </label>
          <UiSelect
            id="text-sort"
            v-model="sort"
            :options="sortOptions"
            label="排序方式"
            @change="processError = ''"
          />
        </div>
        <div class="text-field">
          <label for="text-letter-case">
            大小写转换
          </label>
          <UiSelect
            id="text-letter-case"
            v-model="letterCase"
            :options="letterCaseOptions"
            label="大小写转换"
            @change="processError = ''"
          />
        </div>
        <div class="text-field">
          <label for="text-split-by">
            输入分隔符
          </label>
          <UiSelect
            id="text-split-by"
            v-model="splitBy"
            :options="separatorOptions"
            label="输入分隔符"
            @change="processError = ''"
          />
          <input
            v-if="splitBy === 'custom'"
            v-model="customSplit"
            class="text-control mono"
            type="text"
            autocomplete="off"
            spellcheck="false"
            :maxlength="MAX_TEXT_SEPARATOR_LENGTH"
            placeholder="例如 | 或 ，"
            aria-label="自定义输入分隔符"
            required
          />
        </div>
        <div class="text-field">
          <label for="text-join-by">
            输出分隔符
          </label>
          <UiSelect
            id="text-join-by"
            v-model="joinBy"
            :options="separatorOptions"
            label="输出分隔符"
            @change="processError = ''"
          />
          <input
            v-if="joinBy === 'custom'"
            v-model="customJoin"
            class="text-control mono"
            type="text"
            autocomplete="off"
            spellcheck="false"
            :maxlength="MAX_TEXT_SEPARATOR_LENGTH"
            placeholder="例如 | 或 ，"
            aria-label="自定义输出分隔符"
            required
          />
        </div>
      </div>
      <p class="text-hint">
        依次执行去空白、删空项、大小写转换、去重、排序，再用指定分隔符拼接。按输入分隔符拆分处理；自定义分隔符为纯文本。
      </p>
    </section>

    <div class="text-edit-grid">
      <div class="text-editor-field">
        <div class="text-editor-heading">
          <label for="text-tool-source">
            原始文本
          </label>
          <span class="text-stats">
            {{ format(sourceStats.characters) }} 字符 · {{ format(sourceStats.lines) }} 行
          </span>
        </div>
        <textarea
          id="text-tool-source"
          v-model="source"
          class="text-control text-editor"
          :aria-invalid="sourceTooLong"
          :aria-describedby="sourceTooLong ? 'text-tool-error text-tool-limit' : 'text-tool-limit'"
          placeholder="粘贴需要去重、排序或转换的文本…"
          spellcheck="false"
          autocomplete="off"
        ></textarea>
        <p
          id="text-tool-limit"
          class="text-hint"
        >
          最多 100,000 个 UTF-16 单元。
        </p>
      </div>
      <div class="text-editor-field">
        <div class="text-editor-heading">
          <label for="text-tool-result">
            处理结果 <span
              v-if="stale"
              class="text-stale"
            >
              待更新
            </span>
          </label>
          <span class="text-stats">
            {{ format(resultStats.characters) }} 字符 · {{ format(resultStats.lines) }} 行
          </span>
        </div>
        <textarea
          id="text-tool-result"
          class="text-control text-editor output"
          :value="result?.value ?? ''"
          readonly
          spellcheck="false"
          placeholder="处理结果将在这里显示。"
        ></textarea>
        <p class="text-hint">
          原始文本不变，结果可直接复制。
        </p>
      </div>
    </div>

    <div class="text-actions">
      <button
        type="submit"
        class="text-btn primary"
        :disabled="source.length === 0 || sourceTooLong"
      >
        开始处理
      </button>
      <button
        type="button"
        class="text-btn"
        :disabled="!validResult || !result?.value"
        @click="copyResult"
      >
        复制结果
      </button>
      <span class="text-spacer"></span>
      <button
        type="button"
        class="text-btn ghost"
        @click="sample"
      >
        填入示例
      </button>
      <button
        type="button"
        class="text-btn ghost"
        :disabled="source.length === 0 && result === null"
        @click="clear"
      >
        清空
      </button>
    </div>
    <p
      v-if="displayError"
      id="text-tool-error"
      class="text-notice error"
      role="alert"
    >
      {{ displayError }}
    </p>
    <p
      v-else-if="stale"
      class="text-notice"
      role="status"
    >
      文本或规则已修改，点击“开始处理”刷新结果。
    </p>
    <p
      v-else-if="result && validResult"
      class="text-notice success"
      role="status"
    >
      处理完成：{{ format(result.inputItems) }} 项 → {{ format(result.outputItems) }} 项<span v-if="result.removedEmpty">
        ，移除 {{ format(result.removedEmpty) }} 个空项
      </span><span v-if="result.removedDuplicate">
        ，去除 {{ format(result.removedDuplicate) }} 个重复项
      </span>。
    </p>
    <p class="text-hint local">
      文本处理完全在浏览器中完成，不会上传输入或处理结果。
    </p>
  </form>
</template>

<style scoped>
.text-workspace {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 16px;
}

.text-rules {
  display: grid;
  margin: 0;
  padding: 16px;
  border: 1px solid var(--tool-border);
  border-radius: 12px;
  background: var(--tool-muted);
  min-width: 0;
  gap: 12px;
}

.text-rules-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.text-rules-heading h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.text-options,
.text-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.text-check {
  display: inline-flex;
  align-items: center;
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--tool-surface);
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 14px;
  color: var(--vp-c-text-1);
  gap: 8px;
}

.text-check.selected {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.text-check input {
  flex: none;
  width: 16px;
  height: 16px;
  appearance: auto;
  accent-color: var(--vp-c-brand-1);
}

.text-rule-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: start;
  gap: 12px;
}

.text-field,
.text-editor-field {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 8px;
}

.text-field > span,
.text-field > label,
.text-editor-heading > label {
  font-size: 14px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.text-control {
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
  background-color: var(--tool-surface);
  width: 100%;
  min-width: 0;
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  font-size: 14px;
  color: var(--vp-c-text-1);
}

input.text-control {
  padding: 8px var(--ms-form-padding, 12px);
}

.text-control.mono,
.text-editor {
  font-family: var(--vp-font-family-mono);
}

.text-control::placeholder {
  opacity: 0.8;
  color: var(--vp-c-text-2);
}

.text-control[aria-invalid="true"] {
  border-color: var(--vp-c-danger-1);
}

.text-edit-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 16px;
  min-width: 0;
}

.text-editor-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  min-height: var(--ms-form-compact-height, 32px);
  gap: 4px 8px;
}

.text-stats {
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.text-editor {
  padding: 14px;
  height: clamp(250px, 34vh, 360px);
  min-height: 250px;
  line-height: 1.7;
  overflow: auto;
  resize: vertical;
}

.text-editor.output {
  background: var(--tool-muted);
}

.text-workspace.is-fullscreen .text-editor {
  height: clamp(320px, 55vh, 740px);
}

.text-stale {
  display: inline-block;
  margin-left: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--tool-muted);
  font-size: 12px;
  font-weight: 500;
  color: var(--vp-c-text-2);
}

.text-spacer {
  flex: 1;
}

.text-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px 14px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--tool-surface);
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  color: var(--vp-c-text-1);
  transition:
    background-color 150ms,
    color 150ms,
    border-color 150ms;
}

.text-btn:hover:not(:disabled) {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.text-btn.primary {
  border-color: transparent;
  background: var(--vp-button-brand-bg);
  color: var(--vp-button-brand-text, white);
}

.text-btn.primary:hover:not(:disabled) {
  border-color: transparent;
  background: var(--vp-button-brand-hover-bg);
  color: var(--vp-button-brand-hover-text);
}

.text-btn.ghost {
  border-color: transparent;
  background: transparent;
  color: var(--vp-c-text-2);
}

.text-rules-heading .text-btn {
  padding: 5px 10px;
  min-height: var(--ms-form-compact-height, 32px);
  font-size: 12px;
}

.text-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.text-workspace :is(button, input, textarea):focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.text-hint,
.text-notice {
  margin: 0;
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-text-2);
  overflow-wrap: anywhere;
}

.text-hint.local {
  color: var(--vp-c-text-2);
}

.text-notice {
  padding: 10px 12px;
  border: 1px solid var(--tool-border);
  border-radius: 8px;
  background: var(--tool-muted);
}

.text-notice.success {
  border-color: transparent;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.text-notice.error {
  border-color: transparent;
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
}

/* 桌面并列编辑区共享标题、文本框和说明三行，标题折行时也保持框体顶边对齐。 */
@supports (grid-template-rows: subgrid) {
  @media (min-width: 761px) {
    .text-edit-grid {
      row-gap: 8px;
    }

    .text-editor-field {
      display: grid;
      grid-template-rows: subgrid;
      align-self: stretch;
      grid-row: span 3;
    }
  }
}

@media (max-width: 760px) {
  .text-rule-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .text-edit-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .text-control {
    font-size: 16px;
  }

  .text-editor,
  .text-workspace.is-fullscreen .text-editor {
    height: 30vh;
    min-height: 220px;
  }

  .text-rules {
    padding: 12px;
  }
}

@media (max-width: 480px) {
  .text-rule-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .text-spacer {
    display: none;
  }
}

@media (max-width: 640px), (pointer: coarse) {
  .text-rules-heading .text-btn {
    min-height: var(--ms-form-height, 44px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .text-btn {
    transition: none;
  }
}
</style>
