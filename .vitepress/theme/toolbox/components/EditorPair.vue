<script setup lang="ts">

/** JSON 和编码工具共用的双栏编辑器，保留各自的输入限制、标签及控件标识。 */
import {
  useToolFeedback
} from "../composables/useToolFeedback.ts";

defineProps<{
  inputId: string;
  outputId: string;
  inputLabel: string;
  placeholder: string;
  maxLength: number;
  output: string;
}>();

const input = defineModel<string>({
  required: true
});

const {
  copyText
} = useToolFeedback();
</script>

<template>
  <div class="toolbox-edit-grid">
    <div class="toolbox-field">
      <div class="toolbox-field-header">
        <label :for="inputId">
          {{ inputLabel }}
        </label>
        <span>{{ input.length.toLocaleString() }} 字符</span>
      </div>
      <textarea
        :id="inputId"
        v-model="input"
        class="toolbox-editor"
        :maxlength="maxLength"
        :placeholder="placeholder"
        spellcheck="false"
      ></textarea>
    </div>
    <div class="toolbox-field">
      <div class="toolbox-field-header">
        <label :for="outputId">
          转换结果
        </label>
        <button
          type="button"
          class="toolbox-btn small"
          :disabled="!output"
          @click="copyText(output)"
        >
          复制
        </button>
      </div>
      <textarea
        :id="outputId"
        :value="output"
        readonly
        class="toolbox-editor toolbox-output"
        placeholder="转换结果将显示在这里"
        spellcheck="false"
      ></textarea>
    </div>
  </div>
</template>
