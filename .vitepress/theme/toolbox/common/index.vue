<script setup lang="ts">

/** 保留各常用工具的输入状态，并同步父级传入的子标签。 */
import {
  ref,
  watch
} from "vue";

import NetworkLookup from "./components/NetworkLookup.vue";
import TextWorkspace from "./components/TextWorkspace.vue";
import type {
  TCommonToolId
} from "../utils/tool-route.ts";

const props = defineProps<{
  fullscreen?: boolean;
  subtool?: TCommonToolId;
}>();

const emit = defineEmits<{
  copy: [value: string];
  change: [id: TCommonToolId];
}>();

const tabs: {
  id: TCommonToolId;
  label: string;
}[] = [
  {
    id: "ip",
    label: "IP 查询"
  },
  {
    id: "dns",
    label: "DNS 查询"
  },
  {
    id: "text",
    label: "文本处理"
  }
];

// 父级负责 URL 状态，本组件保留各工作区实例；恢复标签不会自动发起网络请求。
const active = ref<TCommonToolId>(props.subtool || "ip");

watch(() => {
  return props.subtool;
}, id => {
  if (id) {
    active.value = id;
  }
});

/**
 * 选择常用工具，并通知父级更新地址。
 * @param id 目标工具标识。
 * @returns {void} 无返回值
 */
function choose(id: TCommonToolId): void {
  if (active.value === id) {
    return;
  }

  active.value = id;
  emit("change", id);
}
</script>

<template>
  <div class="common-tools">
    <div
      class="common-tabs"
      role="group"
      aria-label="常用工具集"
    >
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        :class="{ selected: active === tab.id }"
        :aria-pressed="active === tab.id"
        @click="choose(tab.id)"
      >
        {{ tab.label }}
      </button>
    </div>
    <NetworkLookup
      v-show="active === 'ip'"
      kind="ip"
      @copy="emit('copy', $event)"
    />
    <NetworkLookup
      v-show="active === 'dns'"
      kind="dns"
      @copy="emit('copy', $event)"
    />
    <div
      v-show="active === 'text'"
      class="common-text"
    >
      <p class="common-local-note">
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect
            x="5"
            y="10"
            width="14"
            height="11"
            rx="2"
          /><path d="M8 10V7a4 4 0 0 1 8 0v3" />
        </svg>
        文本处理在当前浏览器完成，不发送输入内容。
      </p>
      <TextWorkspace
        :fullscreen="fullscreen"
        @copy="emit('copy', $event)"
      />
    </div>
  </div>
</template>

<style scoped>
.common-tools {
  display: grid;
  gap: 20px;
  min-width: 0;
}

.common-tabs {
  display: inline-flex;
  padding: 4px;
  border: 1px solid var(--tool-border);
  border-radius: 10px;
  box-sizing: border-box;
  background: var(--tool-muted);
  max-width: 100%;
  justify-self: start;
  gap: 4px;
}

.common-tabs button {
  padding: 8px 16px;
  border: 1px solid transparent;
  border-radius: 6px;
  min-width: 96px;
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--vp-c-text-2);
  transition:
    color 150ms,
    background-color 150ms,
    border-color 150ms;
}

.common-tabs button:hover {
  color: var(--vp-c-brand-1);
}

.common-tabs button.selected {
  border-color: var(--tool-border);
  background: var(--tool-surface);
  color: var(--vp-c-brand-1);
}

.common-tabs button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 1px;
}

.common-text {
  display: grid;
  min-width: 0;
  gap: 16px;
}

.common-local-note {
  display: flex;
  align-items: flex-start;
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-text-2);
  gap: 8px;
}

.common-local-note svg {
  flex: none;
  margin-top: 2px;
  color: var(--vp-c-brand-1);
}

@media (max-width: 640px) {
  .common-tools {
    gap: 16px;
  }

  .common-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    justify-self: stretch;
    width: 100%;
  }

  .common-tabs button {
    min-width: 0;
    padding-inline: 8px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .common-tabs button {
    transition: none;
  }
}
</style>
