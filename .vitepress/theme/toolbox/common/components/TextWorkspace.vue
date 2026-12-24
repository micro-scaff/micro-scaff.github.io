<script setup lang="ts">
/**
 * 文本规则编辑器：原文和处理结果分别保存，处理过程不会覆盖输入。
 * 记录生成结果时的原文与规则签名；任一变化都将结果标记为待更新，防止误复制旧结果。
 */
import { computed, ref } from 'vue';
import UiSelect from '../../../UiSelect.vue';
import { MAX_TEXT_LENGTH } from '../../utils/text.ts';
import type { ITextRules } from '../utils/text-tools.ts';
import { countText, defaultTextRules, processText, MAX_TEXT_SEPARATOR_LENGTH } from '../utils/text-tools.ts';

withDefaults(defineProps<{ fullscreen?: boolean }>(), { fullscreen: false });
const emit = defineEmits<{ copy: [value: string] }>();

const sortOptions = [
  { value: 'none', label: '保持原顺序' },
  { value: 'asc', label: '升序排列' },
  { value: 'desc', label: '降序排列' }
] as const;
const letterCaseOptions = [
  { value: 'none', label: '保持原样' },
  { value: 'upper', label: '转为大写' },
  { value: 'lower', label: '转为小写' }
] as const;
const separatorOptions = [
  { value: 'newline', label: '换行' },
  { value: 'comma', label: '逗号 (,)' },
  { value: 'semicolon', label: '分号 (;)' },
  { value: 'tab', label: '制表符 (Tab)' },
  { value: 'space', label: '空格' },
  { value: 'custom', label: '自定义' },
] as const;
type Separator = typeof separatorOptions[number]['value'];
const separators: Record<Exclude<Separator, 'custom'>, string> = {
  newline: '\n', comma: ',', semicolon: ';', tab: '\t', space: ' ',
};

const source = ref('');
const trim = ref(false);
const removeEmpty = ref(false);
const deduplicate = ref(false);
const sort = ref<ITextRules['sort']>('none');
const letterCase = ref<ITextRules['letterCase']>('none');
const splitBy = ref<Separator>('newline');
const joinBy = ref<Separator>('newline');
const customSplit = ref('');
const customJoin = ref('');
const result = ref<ReturnType<typeof processText> | null>(null);
const resultSource = ref('');
const resultRules = ref('');
const processError = ref('');

const sourceStats = computed(() => countText(source.value));
const resultStats = computed(() => countText(result.value?.value ?? ''));
const sourceTooLong = computed(() => source.value.length > MAX_TEXT_LENGTH);
const rules = computed(() => ({
  ...defaultTextRules(),
  trim: trim.value,
  removeEmpty: removeEmpty.value,
  deduplicate: deduplicate.value,
  sort: sort.value,
  letterCase: letterCase.value,
  splitBy: splitBy.value === 'custom' ? customSplit.value : separators[splitBy.value],
  joinBy: joinBy.value === 'custom' ? customJoin.value : separators[joinBy.value],
}));
const rulesSignature = computed(() => JSON.stringify(rules.value));
const stale = computed(() => result.value !== null && (source.value !== resultSource.value || resultRules.value !== rulesSignature.value));
const validResult = computed(() => result.value !== null && !stale.value && !processError.value);
const displayError = computed(() => sourceTooLong.value ? `输入内容不能超过 ${MAX_TEXT_LENGTH.toLocaleString('zh-CN')} 个 UTF-16 单元，请缩短文本后重试。` : processError.value);
const format = (value: number) => value.toLocaleString('zh-CN');

function transform() {
  processError.value = '';
  try {
    result.value = processText(source.value, rules.value);
    resultSource.value = source.value;
    resultRules.value = rulesSignature.value;
  } catch (error) {
    processError.value = error instanceof Error ? error.message : '文本处理失败，请检查输入。';
  }
}

function resetRules() {
  trim.value = removeEmpty.value = deduplicate.value = false;
  sort.value = letterCase.value = 'none';
  splitBy.value = joinBy.value = 'newline';
  customSplit.value = customJoin.value = '';
  processError.value = '';
}

function sample() {
  resetRules();
  source.value = ' Vue\nReact\nVue\n\n TypeScript  \nReact\nJavaScript';
  trim.value = removeEmpty.value = deduplicate.value = true;
  transform();
}

function clear() {
  source.value = '';
  result.value = null;
  resultSource.value = resultRules.value = processError.value = '';
}

function copyResult() {
  if (validResult.value && result.value?.value) emit('copy', result.value.value);
}
</script>

<template>
  <form class="text-workspace" :class="{ 'is-fullscreen': fullscreen }" @submit.prevent="transform" @input="processError = ''" @change="processError = ''">
    <section class="text-rules" aria-labelledby="text-rules-heading">
      <div class="text-rules-heading">
        <h3 id="text-rules-heading">处理规则</h3>
        <button class="text-btn ghost" type="button" @click="resetRules">重置规则</button>
      </div>
      <div class="text-options">
        <label class="text-check" :class="{ selected: trim }"><input v-model="trim" type="checkbox"/> 去除首尾空白</label>
        <label class="text-check" :class="{ selected: removeEmpty }"><input v-model="removeEmpty" type="checkbox"/> 删除空行</label>
        <label class="text-check" :class="{ selected: deduplicate }"><input v-model="deduplicate" type="checkbox"/> 去重（保留顺序）</label>
      </div>
      <div class="text-rule-grid">
        <div class="text-field">
          <label for="text-sort">排序方式</label>
          <UiSelect id="text-sort" v-model="sort" :options="sortOptions" label="排序方式" @change="processError = ''" />
        </div>
        <div class="text-field">
          <label for="text-letter-case">大小写转换</label>
          <UiSelect id="text-letter-case" v-model="letterCase" :options="letterCaseOptions" label="大小写转换" @change="processError = ''" />
        </div>
        <div class="text-field">
          <label for="text-split-by">输入分隔符</label>
          <UiSelect id="text-split-by" v-model="splitBy" :options="separatorOptions" label="输入分隔符" @change="processError = ''" />
          <input v-if="splitBy === 'custom'" v-model="customSplit" class="text-control mono" type="text" autocomplete="off" spellcheck="false" :maxlength="MAX_TEXT_SEPARATOR_LENGTH" placeholder="例如 | 或 ，" aria-label="自定义输入分隔符" required/>
        </div>
        <div class="text-field">
          <label for="text-join-by">输出分隔符</label>
          <UiSelect id="text-join-by" v-model="joinBy" :options="separatorOptions" label="输出分隔符" @change="processError = ''" />
          <input v-if="joinBy === 'custom'" v-model="customJoin" class="text-control mono" type="text" autocomplete="off" spellcheck="false" :maxlength="MAX_TEXT_SEPARATOR_LENGTH" placeholder="例如 | 或 ，" aria-label="自定义输出分隔符" required/>
        </div>
      </div>
      <p class="text-hint">依次执行去空白、删空项、大小写转换、去重、排序，再用指定分隔符拼接。按输入分隔符拆分处理；自定义分隔符为纯文本。</p>
    </section>

    <div class="text-edit-grid">
      <div class="text-editor-field">
        <div class="text-editor-heading">
          <label for="text-tool-source">原始文本</label>
          <span class="text-stats">{{ format(sourceStats.characters) }} 字符 · {{ format(sourceStats.lines) }} 行</span>
        </div>
        <textarea id="text-tool-source" v-model="source" class="text-control text-editor" :aria-invalid="sourceTooLong" :aria-describedby="sourceTooLong ? 'text-tool-error text-tool-limit' : 'text-tool-limit'" placeholder="粘贴需要去重、排序或转换的文本…" spellcheck="false" autocomplete="off"/>
        <p id="text-tool-limit" class="text-hint">最多 100,000 个 UTF-16 单元。</p>
      </div>
      <div class="text-editor-field">
        <div class="text-editor-heading">
          <label for="text-tool-result">处理结果 <span v-if="stale" class="text-stale">待更新</span></label>
          <span class="text-stats">{{ format(resultStats.characters) }} 字符 · {{ format(resultStats.lines) }} 行</span>
        </div>
        <textarea id="text-tool-result" class="text-control text-editor output" :value="result?.value ?? ''" readonly spellcheck="false" placeholder="处理结果将在这里显示。"/>
        <p class="text-hint">原始文本不变，结果可直接复制。</p>
      </div>
    </div>

    <div class="text-actions">
      <button type="submit" class="text-btn primary" :disabled="!source.length || sourceTooLong">开始处理</button>
      <button type="button" class="text-btn" :disabled="!validResult || !result?.value" @click="copyResult">复制结果</button>
      <span class="text-spacer"/>
      <button type="button" class="text-btn ghost" @click="sample">填入示例</button>
      <button type="button" class="text-btn ghost" :disabled="!source.length && result === null" @click="clear">清空</button>
    </div>
    <p v-if="displayError" id="text-tool-error" class="text-notice error" role="alert">{{ displayError }}</p>
    <p v-else-if="stale" class="text-notice" role="status">文本或规则已修改，点击“开始处理”刷新结果。</p>
    <p v-else-if="result && validResult" class="text-notice success" role="status">
      处理完成：{{ format(result.inputItems) }} 项 → {{ format(result.outputItems) }} 项<span v-if="result.removedEmpty">，移除 {{ format(result.removedEmpty) }} 个空项</span><span v-if="result.removedDuplicate">，去除 {{ format(result.removedDuplicate) }} 个重复项</span>。
    </p>
    <p class="text-hint local">文本处理完全在浏览器中完成，不会上传输入或处理结果。</p>
  </form>
</template>

<style scoped>
.text-workspace { min-width: 0; display: flex; flex-direction: column; gap: 16px; }
.text-rules { min-width: 0; display: grid; gap: 12px; margin: 0; padding: 16px; border: 1px solid var(--tool-border); border-radius: 12px; background: var(--tool-muted); }
.text-rules-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.text-rules-heading h3 { margin: 0; color: var(--vp-c-text-1); font-size: 15px; font-weight: 650; }
.text-options, .text-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.text-check { min-height: var(--ms-form-height, 44px); padding: 8px var(--ms-form-padding, 12px); display: inline-flex; align-items: center; gap: 8px; background: var(--tool-surface); border: 1px solid var(--tool-border); border-radius: var(--ms-form-radius, 8px); color: var(--vp-c-text-1); font-size: 14px; line-height: var(--ms-form-line-height, 20px); cursor: pointer; }
.text-check.selected { background: var(--vp-c-brand-soft); border-color: var(--vp-c-brand-1); color: var(--vp-c-brand-1); }
.text-check input { appearance: auto; width: 16px; height: 16px; flex: none; accent-color: var(--vp-c-brand-1); }
.text-rule-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: start; gap: 12px; }
.text-field, .text-editor-field { min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.text-field > span, .text-field > label, .text-editor-heading > label { font-size: 14px; font-weight: 600; color: var(--vp-c-text-1); }
.text-control { box-sizing: border-box; width: 100%; min-width: 0; min-height: var(--ms-form-height, 44px); border: 1px solid var(--tool-border); border-radius: var(--ms-form-radius, 8px); font-size: 14px; line-height: var(--ms-form-line-height, 20px); color: var(--vp-c-text-1); background-color: var(--tool-surface); }
input.text-control { padding: 8px var(--ms-form-padding, 12px); }
.text-control.mono, .text-editor { font-family: var(--vp-font-family-mono); }
.text-control::placeholder { color: var(--vp-c-text-2); opacity: .8; }
.text-control[aria-invalid='true'] { border-color: var(--vp-c-danger-1); }
.text-edit-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 16px; min-width: 0; }
.text-editor-heading { min-height: var(--ms-form-compact-height, 32px); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px 8px; }
.text-stats { font-variant-numeric: tabular-nums; overflow-wrap: anywhere; font-size: 12px; color: var(--vp-c-text-2); }
.text-editor { min-height: 250px; height: clamp(250px, 34vh, 360px); padding: 14px; line-height: 1.7; resize: vertical; overflow: auto; }
.text-editor.output { background: var(--tool-muted); }
.text-workspace.is-fullscreen .text-editor { height: clamp(320px, 55vh, 740px); }
.text-stale { display: inline-block; margin-left: 4px; padding: 1px 7px; border-radius: 999px; font-weight: 500; font-size: 12px; color: var(--vp-c-text-2); background: var(--tool-muted); }
.text-spacer { flex: 1; }
.text-btn { display: inline-flex; align-items: center; justify-content: center; min-height: var(--ms-form-height, 44px); padding: 8px 14px; border: 1px solid var(--tool-border); border-radius: var(--ms-form-radius, 8px); font-size: 13px; line-height: var(--ms-form-line-height, 20px); font-weight: 600; color: var(--vp-c-text-1); background: var(--tool-surface); cursor: pointer; transition: background-color 150ms, color 150ms, border-color 150ms; }
.text-btn:hover:not(:disabled) { color: var(--vp-c-brand-1); border-color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
.text-btn.primary { color: var(--vp-button-brand-text, white); background: var(--vp-button-brand-bg); border-color: transparent; }
.text-btn.primary:hover:not(:disabled) { color: var(--vp-button-brand-hover-text); background: var(--vp-button-brand-hover-bg); border-color: transparent; }
.text-btn.ghost { background: transparent; border-color: transparent; color: var(--vp-c-text-2); }
.text-rules-heading .text-btn { min-height: var(--ms-form-compact-height, 32px); padding: 5px 10px; font-size: 12px; }
.text-btn:disabled { opacity: .5; cursor: not-allowed; }
.text-workspace :is(button, input, textarea):focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.text-hint, .text-notice { margin: 0; color: var(--vp-c-text-2); font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
.text-hint.local { color: var(--vp-c-text-2); }
.text-notice { padding: 10px 12px; border: 1px solid var(--tool-border); border-radius: 8px; background: var(--tool-muted); }
.text-notice.success { background: var(--vp-c-brand-soft); border-color: transparent; color: var(--vp-c-brand-1); }
.text-notice.error { background: var(--vp-c-danger-soft); border-color: transparent; color: var(--vp-c-danger-1); }
/* 桌面并列编辑区共享标题、文本框和说明三行，标题折行时也保持框体顶边对齐。 */
@supports (grid-template-rows: subgrid) {
  @media (min-width: 761px) {
    .text-edit-grid { row-gap: 8px; }
    .text-editor-field { display: grid; align-self: stretch; grid-row: span 3; grid-template-rows: subgrid; }
  }
}
@media (max-width: 760px) {
  .text-rule-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .text-edit-grid { grid-template-columns: minmax(0, 1fr); }
  .text-control { font-size: 16px; }
  .text-editor, .text-workspace.is-fullscreen .text-editor { min-height: 220px; height: 30vh; }
  .text-rules { padding: 12px; }
}
@media (max-width: 480px) {
  .text-rule-grid { grid-template-columns: minmax(0, 1fr); }
  .text-spacer { display: none; }
}
@media (max-width: 640px), (pointer: coarse) { .text-rules-heading .text-btn { min-height: var(--ms-form-height, 44px); } }
@media (prefers-reduced-motion: reduce) { .text-btn { transition: none; } }
</style>
