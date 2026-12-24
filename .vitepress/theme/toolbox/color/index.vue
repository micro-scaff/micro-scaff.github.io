<script setup lang="ts">

/** 让文本输入与取色器共用颜色转换逻辑，同步更新色块和三种颜色表示。 */
import {
  computed,
  ref
} from "vue";

import ResultList from "../components/ResultList.vue";
import {
  useToolFeedback
} from "../composables/useToolFeedback.ts";
import {
  convertColor
} from "./utils/color.ts";

const {
  show, fail, resetFeedback
} = useToolFeedback();

const colorInput = ref("");

const colorResult = ref<ReturnType<typeof convertColor> | null>(null);

const colorFields = computed(() => {
  return (colorResult.value ? [
    {
      label: "HEX",
      value: colorResult.value.hex
    },
    {
      label: "RGB",
      value: colorResult.value.rgb
    },
    {
      label: "HSL",
      value: colorResult.value.hsl
    }
  ] : []);
});

/**
 * 解析并转换颜色，失败时清除旧的预览。
 * @returns {void} 无返回值
 */
function runColor(): void {
  resetFeedback();

  try {
    colorResult.value = convertColor(colorInput.value);
    show("success", "颜色已转换。");
  } catch (error) {
    colorResult.value = null;
    fail(error);
  }
}

/**
 * 使用取色器选中的颜色重新计算。
 * @param event 颜色输入框触发的事件。
 * @returns {void} 无返回值
 */
function pickColor(event: Event): void {
  colorInput.value = (event.target as HTMLInputElement).value;
  runColor();
}

/**
 * 清空颜色输入、预览及提示。
 * @returns {void} 无返回值
 */
function clearColor(): void {
  colorInput.value = "";
  colorResult.value = null;
  resetFeedback();
}

/**
 * 填入示例颜色并立即显示转换值。
 * @returns {void} 无返回值
 */
function sampleColor(): void {
  clearColor();
  colorInput.value = "#4F46E5";
  runColor();
}
</script>

<template>
  <div class="toolbox-color-grid">
    <div class="toolbox-field">
      <label for="tool-color-input">
        输入颜色
      </label>
      <input
        id="tool-color-input"
        v-model="colorInput"
        type="text"
        class="toolbox-input mono"
        placeholder="#4F46E5"
        maxlength="100"
        @keydown.enter="runColor"
      />
      <p class="toolbox-hint">
        支持 #RGB、#RRGGBB、rgb(r, g, b) 与 hsl(h, s%, l%)（不含透明通道）。
      </p>
      <label
        class="toolbox-picker"
        for="tool-color-picker"
      >
        <input
          id="tool-color-picker"
          type="color"
          :value="colorResult?.hex || '#4F46E5'"
          @input="pickColor"
        /><span>从取色器选择颜色</span>
      </label>
      <div class="toolbox-controls">
        <button
          type="button"
          class="toolbox-btn primary"
          @click="runColor"
        >
          转换颜色
        </button><button
          type="button"
          class="toolbox-btn ghost"
          @click="sampleColor"
        >
          填入示例
        </button><button
          type="button"
          class="toolbox-btn ghost"
          @click="clearColor"
        >
          清空
        </button>
      </div>
    </div>
    <div
      class="toolbox-field"
      aria-label="颜色转换结果"
    >
      <div
        class="toolbox-swatch"
        :class="{ empty: !colorResult }"
        :style="colorResult ? { backgroundColor: colorResult.hex } : {}"
        role="img"
        :aria-label="colorResult ? `颜色样本 ${colorResult.hex}` : '暂无颜色样本'"
      >
        <span v-if="!colorResult">
          颜色预览
        </span>
      </div>
      <ResultList
        :fields="colorFields"
        empty="转换后显示 HEX、RGB 和 HSL 数值。"
      />
    </div>
  </div>
</template>

<style scoped>
.toolbox-color-grid .toolbox-result-list {
  margin-top: 0;
}

.toolbox-picker {
  display: flex;
  gap: 10px;
  align-items: center;
  min-height: 44px;
  cursor: pointer;
  color: var(--vp-c-text-2);
}

.toolbox-picker > input {
  padding: 3px;
  border: 1px solid var(--tool-border);
  border-radius: 8px;
  width: 52px;
  height: var(--ms-form-height);
  cursor: pointer;
}

.toolbox-swatch {
  display: grid;
  border: 1px solid var(--tool-border);
  border-radius: 10px;
  min-height: 110px;
  font-size: 13px;
  color: var(--vp-c-text-2);
  place-items: center;
}

.toolbox-swatch.empty {
  background: var(--tool-muted);
}

.toolbox-picker input:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}
</style>
