<script setup lang="ts">

/**
 * URL 参数工作区：先解析来源，再独立编辑地址、查询项和片段。
 * 参数用稳定 id 标识，重复键和空值按数组保留；生成结果只编码参数，不访问目标网址。
 */
import {
  computed,
  nextTick,
  ref
} from "vue";

import type {
  IQueryParam,
  IUrlQuery
} from "../../utils/url-query.ts";
import {
  MAX_URL_LENGTH,
  MAX_URL_PARAMS,
  parseUrlQuery,
  buildUrlQuery
} from "../../utils/url-query.ts";

type TQueryEntry = IQueryParam & { id: number };
type TUrlDraft = IUrlQuery<TQueryEntry>;
const emit = defineEmits<{ copy: [value: string] }>();

const source = ref("");

const parsedSource = ref("");

const parseError = ref("");

const feedback = ref("");

const rowList = ref<HTMLElement | null>(null);

const nextId = ref(1);

/**
 * 创建独立的空白查询参数草稿，默认生成带问号的参数串。
 * @returns 尚未指定基础地址、参数或片段的新草稿。
 */
function emptyDraft(): TUrlDraft {
  return {
    base: "",
    fragment: "",
    hasFragment: false,
    hadQuery: false,
    queryOnly: true,
    prefixQuery: true,
    params: []
  };
}

const draft = ref<TUrlDraft>(emptyDraft());

const hasContent = computed(() => {
  return Boolean(draft.value.base || draft.value.params.length > 0 || draft.value.hadQuery || draft.value.hasFragment || draft.value.fragment);
});

const generated = computed(() => {
  if (!hasContent.value) {
    return {
      value: "",
      error: ""
    };
  }

  try {
    const value = buildUrlQuery({
      ...draft.value,
      params: draft.value.params.map(({
        key, value
      }) => {
        return {
          key,
          value
        };
      })
    });

    return {
      value,
      error: ""
    };
  } catch (error) {
    return {
      value: "",
      error: error instanceof Error ? error.message : "链接生成失败，请检查输入。"
    };
  }
});

const repeatKeys = computed(() => {
  const keys = new Map<string, number>();

  for (const {
    key
  } of draft.value.params) {
    keys.set(key, (keys.get(key) || 0) + 1);
  }

  return new Set([
    ...keys
  ].filter(([
    , count
  ]) => {
    return count > 1;
  }).map(([
    key
  ]) => {
    return key;
  }));
});

/**
 * 校验并解析来源，为重复参数分配独立编号，失败时保留上次可编辑的草稿。
 * @returns {void} 无返回值
 */
function parse(): void {
  parseError.value = "";
  feedback.value = "";

  if (!source.value.trim()) {
    parseError.value = "请输入 URL 或查询参数。";

    return;
  }

  try {
    const parsed = parseUrlQuery(source.value);

    draft.value = {
      ...parsed,
      params: parsed.params.map(param => {
        return {
          ...param,
          id: nextId.value++
        };
      })
    };
    parsedSource.value = source.value;
    feedback.value = `解析完成，共 ${draft.value.params.length} 项参数。`;

    if (rowList.value) {
      rowList.value.scrollTop = 0;
    }
  } catch (error) {
    parseError.value = error instanceof Error ? error.message : "解析失败，请检查 URL。";
  }
}

/**
 * 填入包含重复键、空值和片段的示例链接并解析。
 * @returns {void} 无返回值
 */
function sample(): void {
  source.value = "https://example.com/search?keyword=Vue%203&page=1&tag=web&tag=frontend&debug=#results";
  parse();
}

/**
 * 重置输入、已解析的来源、编辑草稿和提示。
 * @returns {void} 无返回值
 */
function clear(): void {
  source.value = "";
  parsedSource.value = "";
  draft.value = emptyDraft();
  parseError.value = "";
  feedback.value = "";
}

/**
 * 添加一项参数，等新行渲染后将焦点移到参数名。
 * @returns {void} 无返回值
 */
function addParameter(): void {
  if (draft.value.params.length >= MAX_URL_PARAMS) {
    return;
  }

  const id = nextId.value++;

  draft.value.params.push({
    key: "",
    value: "",
    id
  });
  feedback.value = "";
  void nextTick(() => {
    return rowList.value?.querySelector<HTMLInputElement>(`#url-param-key-${id}`)?.focus();
  });
}

/**
 * 按编号移除指定行，删除最后一项时同时移除空查询标记。
 * @param id 需删除的参数编号，与参数名无关。
 * @returns {void} 无返回值
 */
function removeParameter(id: number): void {
  draft.value.params = draft.value.params.filter(param => {
    return param.id !== id;
  });

  if (draft.value.params.length === 0) {
    draft.value.hadQuery = false;
  }

  feedback.value = "";
}

/**
 * 同步用户输入的片段与井号标记，清空后不再附加井号。
 * @param event 来自片段输入框的输入事件。
 * @returns {void} 无返回值
 */
function updateFragment(event: Event): void {
  draft.value.fragment = (event.target as HTMLInputElement).value;
  draft.value.hasFragment = draft.value.fragment.length > 0;
}

/**
 * 使用有效的生成结果作为下一轮解析来源。
 * @returns {void} 无返回值
 */
function reuseGenerated(): void {
  if (!generated.value.value || generated.value.error) {
    return;
  }

  source.value = generated.value.value;
  parse();
}
</script>

<template>
  <div class="url-query-workspace">
    <div class="url-source-field">
      <div class="url-field-heading">
        <label for="tool-url-source">
          URL 或查询参数
        </label>
        <span :class="{ 'url-over-limit': source.length > MAX_URL_LENGTH }">
          {{ source.length.toLocaleString('zh-CN') }} / {{ MAX_URL_LENGTH.toLocaleString('zh-CN') }} 字符
        </span>
      </div>
      <textarea
        id="tool-url-source"
        v-model="source"
        class="url-input url-source"
        :aria-invalid="!!parseError || source.length > MAX_URL_LENGTH"
        :aria-describedby="parseError ? 'url-parse-error' : 'url-source-help'"
        placeholder="https://example.com/search?keyword=Vue&page=1#results 或 ?key=value"
        spellcheck="false"
        autocomplete="off"
        @input="parseError = ''; feedback = ''"
      ></textarea>
      <p
        id="url-source-help"
        class="url-hint"
      >
        支持完整网址、相对路径和查询字符串。解析过程在本地完成，不访问输入的网址。
      </p>
      <div class="url-actions">
        <button
          type="button"
          class="url-btn primary"
          @click="parse"
        >
          解析 URL
        </button>
        <span class="url-spacer"></span>
        <button
          type="button"
          class="url-btn ghost"
          @click="sample"
        >
          填入示例
        </button>
        <button
          type="button"
          class="url-btn ghost"
          @click="clear"
        >
          清空
        </button>
      </div>
      <p
        v-if="parseError"
        id="url-parse-error"
        class="url-error"
        role="alert"
      >
        {{ parseError }}
      </p>
      <p
        v-else-if="source !== parsedSource && parsedSource"
        class="url-hint"
      >
        输入链接已修改，点击解析可更新下方参数。
      </p>
      <p
        v-else-if="feedback"
        class="url-feedback"
        role="status"
      >
        {{ feedback }}
      </p>
    </div>

    <div class="url-builder">
      <div class="url-builder-heading">
        <div>
          <h3>链接与参数</h3>
          <p>编辑参数后，生成结果会自动更新。</p>
        </div>
        <button
          type="button"
          class="url-btn url-add"
          :disabled="draft.params.length >= MAX_URL_PARAMS"
          @click="addParameter"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          添加参数
        </button>
      </div>
      <div class="url-path-grid">
        <label class="url-labeled-field">
          <span>基础地址 / 路径</span>
          <input
            v-model="draft.base"
            class="url-input"
            type="text"
            placeholder="https://example.com/search 或 /search"
            spellcheck="false"
            autocomplete="off"
          />
        </label>
        <label class="url-labeled-field">
          <span>Hash（不含 #）</span>
          <input
            :value="draft.fragment"
            class="url-input"
            type="text"
            placeholder="例如 results"
            spellcheck="false"
            autocomplete="off"
            @input="updateFragment"
          />
        </label>
      </div>
      <label
        v-if="!draft.base && draft.queryOnly"
        class="url-check"
      >
        <input
          v-model="draft.prefixQuery"
          type="checkbox"
        /> 生成查询字符串时添加 ? 前缀
      </label>
      <div class="url-param-summary">
        <span>查询参数 <strong>{{ draft.params.length }}</strong> / {{ MAX_URL_PARAMS }}</span>
        <span
          v-if="repeatKeys.size > 0"
          class="url-repeat-summary"
        >
          包含 {{ repeatKeys.size }} 个重复键，保留顺序
        </span>
      </div>
      <div class="url-param-table">
        <!--
 表头与参数行共用一个滚动区域，避免滚动条出现后列宽错位。
-->
        <div
          ref="rowList"
          class="url-param-rows"
        >
          <div
            class="url-param-header"
            aria-hidden="true"
          >
            <span>参数名（Key）</span><span>参数值（Value）</span><span>操作</span>
          </div>
          <div
            v-for="(param, index) in draft.params"
            :key="param.id"
            class="url-param-row"
          >
            <label class="url-param-field">
              <span class="url-mobile-label">
                参数名
              </span>
              <input
                :id="`url-param-key-${param.id}`"
                v-model="param.key"
                :aria-label="`第 ${index + 1} 项参数名`"
                class="url-input"
                type="text"
                placeholder="参数名"
                spellcheck="false"
                autocomplete="off"
              />
            </label>
            <label class="url-param-field">
              <span class="url-mobile-label">
                参数值
              </span>
              <input
                v-model="param.value"
                :aria-label="`第 ${index + 1} 项参数值`"
                class="url-input"
                type="text"
                placeholder="参数值（可为空）"
                spellcheck="false"
                autocomplete="off"
              />
            </label>
            <button
              class="url-delete"
              type="button"
              :aria-label="`删除第 ${index + 1} 项参数`"
              title="删除参数"
              @click="removeParameter(param.id)"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v6m4-6v6" />
              </svg>
            </button>
          </div>
          <div
            v-if="draft.params.length === 0"
            class="url-empty"
          >
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2m3 5a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2" />
            </svg>
            <strong>暂无查询参数</strong>
            <span>解析已有链接，或添加参数开始构建。</span>
          </div>
        </div>
      </div>
      <p class="url-hint">
        参数使用解码后的文本编辑，支持中文、重复键和空值。生成时会自动进行 URL 查询参数编码，空格编码为 +。
      </p>
    </div>

    <div class="url-result">
      <div class="url-field-heading">
        <label for="tool-url-result">
          生成结果
        </label>
        <div class="url-result-actions">
          <button
            class="url-btn small"
            type="button"
            :disabled="!generated.value || !!generated.error"
            @click="reuseGenerated"
          >
            作为输入
          </button>
          <button
            class="url-btn small primary"
            type="button"
            :disabled="!generated.value || !!generated.error"
            @click="emit('copy', generated.value)"
          >
            复制
          </button>
        </div>
      </div>
      <textarea
        id="tool-url-result"
        class="url-input url-output"
        :value="generated.value"
        readonly
        placeholder="生成的 URL 将显示在这里。"
        spellcheck="false"
      ></textarea>
      <p
        v-if="generated.error"
        class="url-error"
        role="alert"
      >
        {{ generated.error }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.url-query-workspace {
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0;
}

.url-source-field,
.url-result {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.url-field-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  min-height: var(--ms-form-compact-height, 32px);
  gap: 8px;
}

.url-field-heading > label,
.url-labeled-field > span {
  font-size: 14px;
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.url-field-heading > span {
  font-size: 12px;
  color: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}

.url-field-heading > .url-over-limit {
  color: var(--vp-c-danger-1);
}

.url-input {
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
  background: var(--tool-surface);
  width: 100%;
  min-width: 0;
  min-height: var(--ms-form-height, 44px);
  font: 14px/var(--ms-form-line-height, 20px) var(--vp-font-family-mono);
  color: var(--vp-c-text-1);
}

.url-input::placeholder {
  opacity: 0.8;
  color: var(--vp-c-text-2);
}

.url-input[aria-invalid="true"] {
  border-color: var(--vp-c-danger-1);
}

.url-source,
.url-output {
  padding: 12px;
  min-height: 90px;
  line-height: 1.65;
  overflow: auto;
  resize: vertical;
  overflow-wrap: anywhere;
}

.url-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.url-spacer {
  flex: 1;
}

.url-btn {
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
  white-space: nowrap;
  color: var(--vp-c-text-1);
  transition:
    color 150ms,
    background-color 150ms,
    border-color 150ms;
  gap: 8px;
}

.url-btn:hover:not(:disabled) {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.url-btn.primary {
  border-color: transparent;
  background: var(--vp-button-brand-bg);
  color: var(--vp-button-brand-text);
}

.url-btn.primary:hover:not(:disabled) {
  border-color: transparent;
  background: var(--vp-button-brand-hover-bg);
  color: var(--vp-button-brand-hover-text);
}

.url-btn.ghost {
  border-color: transparent;
  background: transparent;
  color: var(--vp-c-text-2);
}

.url-btn.small {
  padding: 5px 10px;
  min-height: var(--ms-form-compact-height, 32px);
  font-size: 12px;
}

.url-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.url-query-workspace :is(button, input, textarea):focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.url-hint,
.url-feedback {
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-text-2);
  overflow-wrap: anywhere;
}

.url-feedback {
  color: var(--vp-c-brand-1);
}

.url-error {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--vp-c-danger-soft);
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-danger-1);
  overflow-wrap: anywhere;
}

.url-builder {
  display: grid;
  padding: 18px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-radius-lg, 14px);
  background: var(--tool-muted);
  min-width: 0;
  gap: 14px;
}

.url-builder-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.url-builder-heading h3 {
  font-size: 17px;
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.url-builder-heading p {
  margin-top: 4px;
  line-height: 1.6;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.url-btn.url-add {
  color: var(--vp-c-brand-1);
}

.url-path-grid {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
}

.url-labeled-field {
  display: grid;
  gap: 8px;
  min-width: 0;
}

.url-check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: var(--ms-form-compact-height, 32px);
  cursor: pointer;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.url-check input {
  flex: none;
  width: 16px;
  height: 16px;
  appearance: auto;
  accent-color: var(--vp-c-brand-1);
}

.url-param-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  color: var(--vp-c-text-2);
  gap: 6px 12px;
}

.url-param-summary strong {
  color: var(--vp-c-text-1);
  font-variant-numeric: tabular-nums;
}

.url-repeat-summary {
  font-size: 12px;
  color: var(--vp-c-brand-1);
}

.url-param-table {
  border: 1px solid var(--tool-border);
  border-radius: 10px;
  background: var(--tool-surface);
  min-width: 0;
  overflow: hidden;
}

.url-param-header,
.url-param-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.45fr) var(--ms-form-height, 44px);
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
}

.url-param-header {
  position: sticky;
  top: 0;
  z-index: 1;
  border-bottom: 1px solid var(--tool-border);
  background: var(--tool-muted);
  line-height: var(--ms-form-line-height, 20px);
  font-size: 12px;
  font-weight: 650;
  color: var(--vp-c-text-2);
}

.url-param-header > span:last-child {
  text-align: center;
}

.url-param-rows {
  max-height: 470px;
  overflow-y: auto;
  scrollbar-width: thin;
  scroll-padding-block: 48px 8px;
}

.url-param-row + .url-param-row {
  border-top: 1px solid var(--tool-border);
}

.url-param-field {
  min-width: 0;
}

.url-mobile-label {
  display: none;
}

.url-delete {
  display: grid;
  align-self: center;
  border-radius: var(--ms-form-radius, 8px);
  width: var(--ms-form-height, 44px);
  height: var(--ms-form-height, 44px);
  cursor: pointer;
  color: var(--vp-c-text-2);
  place-items: center;
}

.url-delete:hover {
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
}

.url-empty {
  display: grid;
  padding: 25px 12px;
  line-height: 1.6;
  font-size: 13px;
  text-align: center;
  color: var(--vp-c-text-2);
  justify-items: center;
  gap: 7px;
}

.url-empty svg {
  color: var(--vp-c-brand-1);
}

.url-empty strong {
  font-size: 14px;
  color: var(--vp-c-text-1);
}

.url-output {
  background: var(--tool-muted);
}

.url-result-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

@media (max-width: 640px) {
  .url-query-workspace {
    gap: 18px;
  }

  .url-builder {
    padding: 12px;
    gap: 12px;
  }

  .url-path-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .url-input {
    font-size: 16px;
  }

  .url-param-header {
    display: none;
  }

  .url-param-row {
    grid-template-columns: minmax(0, 1fr) var(--ms-form-height, 44px);
    gap: 8px;
    padding: 10px;
  }

  .url-param-field {
    display: grid;
    gap: 5px;
    grid-column: 1;
  }

  .url-mobile-label {
    display: block;
    font-size: 12px;
    color: var(--vp-c-text-2);
  }

  .url-delete {
    grid-column: 2;
    grid-row: 1 / span 2;
  }

  .url-spacer {
    display: none;
  }

  .url-param-rows {
    max-height: 500px;
    scroll-padding-block: 8px;
  }
}

@media (max-width: 640px), (pointer: coarse) {
  .url-btn.small,
  .url-check {
    min-height: var(--ms-form-height, 44px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .url-btn {
    transition: none;
  }
}
</style>
