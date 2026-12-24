<script setup lang="ts">

/** 在独立 Worker 中匹配正则，管理实时匹配、超时及离开工具时的取消操作。 */
import {
  computed,
  onBeforeUnmount,
  ref,
  watch
} from "vue";

import {
  useToolFeedback
} from "../composables/useToolFeedback.ts";
import {
  MAX_REGEX_PATTERN,
  MAX_REGEX_TEXT,
  MAX_REGEX_RESULTS,
  highlightRegex
} from "./utils/regex.ts";
import type {
  IRegexMatch
} from "./utils/regex.ts";
import type {
  IRegexWorkerRequest,
  TRegexWorkerResponse
} from "./workers/regex-worker.ts";

const props = defineProps<{ active: boolean }>();

const {
  show, fail, resetFeedback, copyText
} = useToolFeedback();

const regexPattern = ref("");

const regexFlags = ref<string[]>([
  "g"
]);

const availableFlags = [
  {
    value: "g",
    label: "全局匹配"
  },
  {
    value: "i",
    label: "忽略大小写"
  },
  {
    value: "m",
    label: "多行"
  },
  {
    value: "s",
    label: "点号匹配换行"
  },
  {
    value: "u",
    label: "Unicode"
  },
  {
    value: "v",
    label: "Unicode 集合"
  },
  {
    value: "y",
    label: "粘连匹配"
  }
];

const regexText = ref("");

const regexMatches = ref<IRegexMatch[] | null>(null);

const regexTruncated = ref(false);

const regexPending = ref(false);

const regexRealtime = ref(true);

const regexResultText = ref("");

const regexParts = computed(() => {
  return (regexMatches.value === null ? [] : highlightRegex(regexResultText.value, regexMatches.value));
});

const regexSummary = computed(() => {
  return (regexMatches.value === null ? "" : (regexTruncated.value ? `匹配超过 ${MAX_REGEX_RESULTS} 项，仅显示前 ${MAX_REGEX_RESULTS} 项。` : `共匹配 ${regexMatches.value.length} 项。`));
});

const task: {
  worker?: Worker;
  timer?: ReturnType<typeof setTimeout>;
  debounce?: ReturnType<typeof setTimeout>;
} = {};

/**
 * 清理延迟任务与超时计时器，终止仍在运行的匹配线程。
 * @returns {void} 无返回值
 */
function stopRegex(): void {
  clearTimeout(task.debounce);
  clearTimeout(task.timer);
  task.debounce = undefined;
  task.timer = undefined;
  task.worker?.terminate();
  task.worker = undefined;
  regexPending.value = false;
}

/**
 * 取消当前用户发起的匹配并显示提示。
 * @returns {void} 无返回值
 */
function cancelRegex(): void {
  if (!regexPending.value) {
    return;
  }

  stopRegex();
  show("error", "已取消匹配。");
}

/**
 * 校验正则输入并在独立线程执行匹配，终止超时或过期的任务。
 * @returns {void} 无返回值
 */
function runRegex(): void {
  stopRegex();
  resetFeedback();
  regexMatches.value = null;
  regexTruncated.value = false;

  try {
    if (regexFlags.value.includes("u") && regexFlags.value.includes("v")) {
      throw new Error("u 与 v 标志位不能同时使用。");
    }

    if (regexPattern.value.length > MAX_REGEX_PATTERN || regexText.value.length > MAX_REGEX_TEXT) {
      throw new Error("表达式或文本超出长度限制。");
    }

    const worker = new Worker(new URL("workers/regex-worker.ts", import.meta.url), {
      type: "module"
    });

    task.worker = worker;
    const sourceText = regexText.value;

    regexPending.value = true;

    worker.addEventListener("message", (event: MessageEvent<TRegexWorkerResponse>) => {
      if (task.worker !== worker) {
        return;
      }

      const {
        data
      } = event;

      stopRegex();

      if (!data.ok) {
        show("error", `匹配失败：${data.error}`);

        return;
      }

      regexMatches.value = data.matches;
      regexTruncated.value = data.truncated;
      regexResultText.value = sourceText;
      show("success", regexSummary.value);
    });

    worker.addEventListener("error", () => {
      if (task.worker !== worker) {
        return;
      }

      stopRegex();
      show("error", "匹配任务无法启动，请重试。");
    });

    // 限时覆盖线程启动与正则执行，避免复杂表达式长期占用资源。
    task.timer = setTimeout(() => {
      if (task.worker !== worker) {
        return;
      }

      stopRegex();
      show("error", "匹配耗时过长，已停止。请简化表达式或缩短文本。");
    }, 2000);
    worker.postMessage({
      pattern: regexPattern.value,
      flags: regexFlags.value.join(""),
      text: sourceText
    } satisfies IRegexWorkerRequest);
  } catch (error) {
    stopRegex();
    fail(error);
  }
}

/**
 * 停止匹配，清空输入、结果和操作反馈。
 * @returns {void} 无返回值
 */
function clearRegex(): void {
  stopRegex();
  regexPattern.value = "";
  regexText.value = "";
  regexMatches.value = null;
  regexTruncated.value = false;
  resetFeedback();
}

/**
 * 填入带有捕获组和全局匹配标志的示例。
 * @returns {void} 无返回值
 */
function sampleRegex(): void {
  clearRegex();
  regexPattern.value = "(\\w+)-(\\d+)";
  regexFlags.value = [
    "g"
  ];
  regexText.value = "Vue-3 React-19 Vite-8";
}

watch([
  regexPattern,
  regexFlags,
  regexText,
  () => {
    return props.active;
  },
  regexRealtime
], () => {
  stopRegex();

  if (!props.active) {
    return;
  }

  resetFeedback();
  regexMatches.value = null;
  regexTruncated.value = false;

  if (regexRealtime.value && regexPattern.value.length > 0) {
    task.debounce = setTimeout(runRegex, 300);
  }
}, {
  deep: true
});
onBeforeUnmount(stopRegex);
</script>

<template>
  <div class="regex-workspace">
    <div class="toolbox-field">
      <label for="tool-regex-pattern">
        正则表达式（不包含首尾 /）
      </label><input
        id="tool-regex-pattern"
        v-model="regexPattern"
        :maxlength="MAX_REGEX_PATTERN"
        type="text"
        class="toolbox-input mono"
        placeholder="(\\w+)-(\\d+)"
        spellcheck="false"
      />
    </div>
    <fieldset class="toolbox-choice-row regex-flags">
      <legend>标志位</legend><label
        v-for="flag in availableFlags"
        :key="flag.value"
        :title="flag.label"
      >
        <input
          v-model="regexFlags"
          type="checkbox"
          :value="flag.value"
        /><code>{{ flag.value }}</code><span>{{ flag.label }}</span>
      </label>
    </fieldset>
    <div class="toolbox-edit-grid">
      <div class="toolbox-field">
        <div class="toolbox-field-header">
          <label for="tool-regex-text">
            待匹配文本
          </label><span>{{ regexText.length.toLocaleString() }} / {{ MAX_REGEX_TEXT.toLocaleString() }}</span>
        </div><textarea
          id="tool-regex-text"
          v-model="regexText"
          :maxlength="MAX_REGEX_TEXT"
          class="toolbox-editor"
          placeholder="输入需要测试的文本"
          spellcheck="false"
        ></textarea>
      </div>
      <div class="toolbox-field">
        <div class="toolbox-field-header">
          <span class="toolbox-field-label">
            匹配结果
          </span><button
            type="button"
            class="toolbox-btn small"
            :disabled="!regexMatches?.length"
            @click="copyText(JSON.stringify(regexMatches, null, 2))"
          >
            复制 JSON
          </button>
        </div>
        <div
          class="toolbox-matches"
          :aria-busy="regexPending"
        >
          <p
            v-if="regexPending"
            class="toolbox-empty"
          >
            正在独立匹配任务中执行…
          </p>
          <p
            v-else-if="regexMatches === null"
            class="toolbox-empty"
          >
            执行匹配以查看位置、匹配内容及捕获组。
          </p>
          <p
            v-else-if="regexMatches.length === 0"
            class="toolbox-empty"
          >
            未找到匹配项。
          </p>
          <ol v-else>
            <li
              v-for="(match, index) in regexMatches"
              :key="index"
            >
              <div class="toolbox-match-meta">
                #{{ index + 1 }} · 索引 {{ match.index }} · 长度 {{ match.length }}
              </div><code>{{ match.text || '（空匹配）' }}</code><div
                v-if="match.groups.length > 0"
                class="toolbox-match-groups"
              >
                捕获组：{{ match.groups.map(group => group === null ? '未匹配' : JSON.stringify(group)).join(' · ') }}<span v-if="match.captureCount > match.groups.length">
                  （仅显示前 {{ match.groups.length }} 组）
                </span>
              </div>
            </li>
          </ol>
        </div>
      </div>
    </div>
    <div
      v-if="regexMatches !== null"
      class="toolbox-highlight"
      aria-label="原文匹配高亮"
    >
      <div class="toolbox-field-label">
        原文匹配高亮
      </div>
      <div class="regex-source">
        <template
          v-for="(part, index) in regexParts"
          :key="index"
        >
          <mark
            v-if="part.matched && !part.empty"
            v-text="part.text"
          ></mark>
          <span
            v-else-if="part.empty"
            class="toolbox-zero-match"
            aria-label="空匹配"
          >▏</span>
          <span
            v-else
            v-text="part.text"
          ></span>
        </template>
      </div>
    </div>
    <div class="toolbox-controls">
      <button
        type="button"
        class="toolbox-btn primary"
        :disabled="regexPending"
        @click="runRegex"
      >
        执行匹配
      </button><button
        v-if="regexPending"
        type="button"
        class="toolbox-btn"
        @click="cancelRegex"
      >
        取消
      </button><label class="toolbox-realtime">
        <input
          v-model="regexRealtime"
          type="checkbox"
        />实时匹配
      </label><span class="toolbox-spacer"></span><button
        type="button"
        class="toolbox-btn ghost"
        @click="sampleRegex"
      >
        填入示例
      </button><button
        type="button"
        class="toolbox-btn ghost"
        @click="clearRegex"
      >
        清空
      </button>
    </div>
    <p class="toolbox-hint">
      表达式最长 500 字符、文本最长 20,000 字符；独立 Worker 最长执行 2 秒，最多显示 200 项。索引与长度按 JavaScript UTF-16 代码单元计数，每项最多展示 20 个捕获组，较长匹配内容会截断。
    </p>
  </div>
</template>

<style scoped>
.regex-flags {
  margin-top: 12px;
}

.toolbox-matches {
  height: 260px;
  overflow: auto;
}

.toolbox-matches ol {
  margin: 0;
  padding: 0;
  list-style: none;
}

.toolbox-matches li {
  padding: 10px 12px;
  border-bottom: 1px solid var(--tool-border);
}

.toolbox-matches li:last-child {
  border-bottom: 0;
}

.toolbox-match-meta {
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.toolbox-matches code {
  font-family: var(--vp-font-family-mono);
  font-size: 13px;
  white-space: pre-wrap;
  color: var(--vp-c-text-1);
  overflow-wrap: anywhere;
}

.toolbox-realtime {
  display: inline-flex;
  align-items: center;
  min-height: var(--ms-form-height);
  cursor: pointer;
  font-size: 13px;
  color: var(--vp-c-text-2);
  gap: 8px;
}

.toolbox-realtime input {
  width: 16px;
  height: 16px;
  appearance: auto;
  accent-color: var(--vp-c-brand-1);
}

.toolbox-realtime input:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.toolbox-highlight {
  margin-top: 16px;
  min-width: 0;
}

.toolbox-highlight .regex-source {
  margin-top: 8px;
  padding: 12px;
  border: 1px solid var(--tool-border);
  border-radius: 8px;
  background: var(--tool-muted);
  max-height: 180px;
  line-height: 1.8;
  overflow: auto;
  font-family: var(--vp-font-family-mono);
  font-size: 13px;
  white-space: pre-wrap;
  color: var(--vp-c-text-1);
  overflow-wrap: anywhere;
}

.toolbox-highlight mark {
  border-bottom: 2px solid var(--vp-c-brand-1);
  border-radius: 2px;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.toolbox-zero-match {
  font-weight: 700;
  color: var(--vp-c-brand-1);
}

.toolbox-match-groups {
  margin-top: 4px;
  font-size: 12px;
  white-space: pre-wrap;
  color: var(--vp-c-text-2);
  overflow-wrap: anywhere;
}
</style>
