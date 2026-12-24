<script setup lang="ts">

/** 按所选单位和时区转换时间戳与日期，保留输入的原始毫秒精度。 */
import {
  computed,
  ref
} from "vue";

import UiSelect from "../../UiSelect.vue";
import ResultList from "../components/ResultList.vue";
import {
  useToolFeedback
} from "../composables/useToolFeedback.ts";
import {
  formatDateInput
} from "../utils/date.ts";
import type {
  TDateZone
} from "../utils/date.ts";
import {
  dateFromText,
  dateFromTimestamp,
  describeDate
} from "./utils/date.ts";
import type {
  TTimestampUnit
} from "./utils/date.ts";

const {
  show, fail, resetFeedback
} = useToolFeedback();

const stampInput = ref("");

const stampUnit = ref<TTimestampUnit>("milliseconds");

const stampUnitOptions = [
  {
    value: "milliseconds",
    label: "毫秒（ms）"
  },
  {
    value: "seconds",
    label: "秒（s）"
  }
] as const;

const dateInput = ref("");

const dateZone = ref<TDateZone>("local");

const dateZoneOptions = [
  {
    value: "local",
    label: "浏览器本地时区"
  },
  {
    value: "utc",
    label: "UTC 世界协调时间"
  }
] as const;

const dateResult = ref<ReturnType<typeof describeDate> | null>(null);

const dateFields = computed(() => {
  return (dateResult.value ? [
    {
      label: "毫秒时间戳",
      value: dateResult.value.milliseconds
    },
    {
      label: "秒时间戳",
      value: dateResult.value.seconds
    },
    {
      label: "UTC（ISO 8601）",
      value: dateResult.value.iso
    },
    {
      label: `本地时间（${dateResult.value.localZone}，${dateResult.value.localOffset}）`,
      value: dateResult.value.local
    }
  ] : []);
});

/**
 * 解析指定一侧的输入，同时生成时间戳和日期结果。
 * @param direction 输入为时间戳或日期文本。
 * @returns {void} 无返回值
 */
function runDate(direction: "timestamp" | "date"): void {
  resetFeedback();

  try {
    const date = direction === "timestamp" ? dateFromTimestamp(stampInput.value, stampUnit.value) : dateFromText(dateInput.value, dateZone.value);

    dateResult.value = describeDate(date);
    show("success", "时间转换完成。");
  } catch (error) {
    dateResult.value = null;
    fail(error);
  }
}

/**
 * 以当前毫秒时间戳生成结果。
 * @returns {void} 无返回值
 */
function useNow(): void {
  stampInput.value = String(Date.now());
  stampUnit.value = "milliseconds";
  runDate("timestamp");
}

/**
 * 清空输入和结果，保留所选单位和时区。
 * @returns {void} 无返回值
 */
function clearDate(): void {
  stampInput.value = "";
  dateInput.value = "";
  dateResult.value = null;
  resetFeedback();
}

/**
 * 生成表示同一时刻的时间戳和日期示例。
 * @returns {void} 无返回值
 */
function sampleDate(): void {
  clearDate();

  // 示例只显示百分之一秒，时间戳也截取到相同精度。
  const now = new Date(Math.floor(Date.now() / 10) * 10);

  stampInput.value = String(stampUnit.value === "seconds" ? now.getTime() / 1000 : now.getTime());
  dateInput.value = formatDateInput(now, dateZone.value);
}
</script>

<template>
  <div class="date-workspace">
    <div class="toolbox-edit-grid toolbox-date-grid">
      <div class="toolbox-field toolbox-inner-card">
        <label for="tool-timestamp">
          时间戳
        </label>
        <input
          id="tool-timestamp"
          v-model="stampInput"
          type="text"
          inputmode="decimal"
          class="toolbox-input mono"
          placeholder="1767225600000"
          maxlength="25"
        />
        <label
          for="tool-timestamp-unit"
          class="toolbox-secondary-label"
        >
          单位
        </label>
        <UiSelect
          id="tool-timestamp-unit"
          v-model="stampUnit"
          :options="stampUnitOptions"
          label="时间戳单位"
        />
        <button
          type="button"
          class="toolbox-btn primary"
          @click="runDate('timestamp')"
        >
          时间戳转日期
        </button>
      </div>
      <div class="toolbox-field toolbox-inner-card">
        <label for="tool-datetime">
          日期时间
        </label>
        <input
          id="tool-datetime"
          v-model="dateInput"
          type="text"
          class="toolbox-input mono"
          placeholder="2026-12-04 14:30:50.61"
          maxlength="30"
          autocomplete="off"
        />
        <label
          for="tool-date-zone"
          class="toolbox-secondary-label"
        >
          日期所属时区
        </label>
        <UiSelect
          id="tool-date-zone"
          v-model="dateZone"
          :options="dateZoneOptions"
          label="日期所属时区"
        />
        <button
          type="button"
          class="toolbox-btn primary"
          @click="runDate('date')"
        >
          日期转时间戳
        </button>
      </div>
    </div>
    <div class="toolbox-controls">
      <button
        type="button"
        class="toolbox-btn"
        @click="useNow"
      >
        获取当前时间
      </button>
      <span class="toolbox-spacer"></span>
      <button
        type="button"
        class="toolbox-btn ghost"
        @click="sampleDate"
      >
        填入示例
      </button>
      <button
        type="button"
        class="toolbox-btn ghost"
        @click="clearDate"
      >
        清空
      </button>
    </div>
    <ResultList
      :fields="dateFields"
      empty="选择转换方式后，这里会同时显示秒、毫秒、UTC 与本地时间。"
    />
    <p class="toolbox-hint">
      日期显示为 YYYY-MM-DD HH:mm:ss.SS（两位小数，截去第三位）；输入最多支持三位小数，时间戳与 ISO 8601 保留完整毫秒精度。
    </p>
  </div>
</template>

<style scoped>
.toolbox-inner-card {
  padding: 16px;
  border: 1px solid var(--tool-border);
  border-radius: 12px;
  background: var(--tool-muted);
}

.toolbox-inner-card .toolbox-btn {
  align-self: start;
  margin-top: 7px;
}

.toolbox-field > .toolbox-secondary-label {
  font-size: 12px;
  color: var(--vp-c-text-2);
}
</style>
