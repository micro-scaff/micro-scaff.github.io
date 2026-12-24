<script setup lang="ts">

/**
 * IP / DNS 查询共用界面，通过 kind 区分输入校验、服务来源和结果格式。
 * 仅表单提交时联网；每次请求分配编号，取消后旧请求的异步回调不能覆盖当前状态。
 */
import {
  computed,
  onBeforeUnmount,
  ref
} from "vue";

import UiSelect from "../../../UiSelect.vue";
import type {
  IDnsLookupResult,
  IIpLookupResult,
  ILookupOptions,
  TDnsType,
  TQuerySource
} from "../utils/network-lookup.ts";
import {
  IP_SOURCES,
  DNS_SOURCES,
  DNS_TYPES,
  normalizePublicIp,
  normalizeDnsName,
  lookupIp,
  lookupDns,
  lookupIpSourceKeys
} from "../utils/network-lookup.ts";

const props = defineProps<{ kind: "ip" | "dns" }>();

const emit = defineEmits<{ copy: [value: string] }>();

const isIp = computed(() => {
  return props.kind === "ip";
});

const hintId = computed(() => {
  return `network-${props.kind}-hint`;
});

const errorId = computed(() => {
  return `network-${props.kind}-error`;
});

const input = ref("");

const type = ref<TDnsType>("A");

const source = ref<TQuerySource>("auto");

const sources = computed(() => {
  return Object.entries(isIp.value ? IP_SOURCES : DNS_SOURCES);
});

const recordTypeOptions = DNS_TYPES.map(value => {
  return {
    value,
    label: value
  };
});

const providerOptions = computed(() => {
  return [
    {
      value: "auto",
      label: isIp.value ? "自动选择（国内优先）" : "自动选择"
    },
    ...(isIp.value ? [
      {
        value: "auto-overseas",
        label: "自动选择（海外优先）"
      }
    ] : []),
    ...sources.value.map(([
      value,
      resolver
    ]) => {
      return {
        value,
        label: resolver.name
      };
    })
  ];
});

const providerLabel = computed(() => {
  return (isIp.value ? "IP 服务" : "DNS 服务");
});

const providerId = computed(() => {
  return `network-${props.kind}-source`;
});

const automaticSource = computed(() => {
  return source.value === "auto" || source.value === "auto-overseas";
});

// 提示面板使用与实际查询相同的顺序，避免用户选择海外优先后仍展示国内服务在前。
const selectedProviders = computed(() => {
  return (isIp.value
    ? lookupIpSourceKeys(source.value).map(key => {
      return [
        key,
        IP_SOURCES[key]
      ] as const;
    })
    : (source.value === "auto" ? sources.value : sources.value.filter(([
      key
    ]) => {
      return key === source.value;
    })));
});

const requestProgress = ref("");

const busy = ref(false);

const queryError = ref("");

const inputError = ref(false);

const feedback = ref("");

const query = ref("");

const queryProvider = ref("");

const ipResult = ref<IIpLookupResult | null>(null);

const dnsResult = ref<IDnsLookupResult | null>(null);

const hasResult = computed(() => {
  return Boolean(ipResult.value || dnsResult.value);
});

// 请求编号和对应的中止控制器只用于异步任务，不参与模板渲染。
const pending: {
  id: number;
  controller?: AbortController;
} = {
  id: 0
};

const ipFields = computed(() => {
  return (ipResult.value ? [
    {
      label: "IP 地址",
      value: ipResult.value.ip
    },
    {
      label: "国家 / 地区",
      value: ipResult.value.country
    },
    {
      label: "省 / 州",
      value: ipResult.value.region
    },
    {
      label: "城市",
      value: ipResult.value.city
    },
    {
      label: "所属网络 / 运营组织",
      value: ipResult.value.company
    },
    {
      label: "ASN",
      value: ipResult.value.asn
    },
    {
      label: "时区",
      value: ipResult.value.timezone
    }
  ] : []);
});

const dnsMessage = computed(() => {
  const result = dnsResult.value;

  if (!result) {
    return "";
  }

  if (result.status === 3) {
    return "该域名不存在（NXDOMAIN）。请检查域名后重新查询。";
  }

  if (result.status !== 0) {
    return `DNS 服务返回 ${result.statusName}，未能完成解析。可稍后重试或切换服务。`;
  }

  if (result.records.length === 0) {
    return "域名没有返回所选类型的记录。可尝试选择另一种记录类型。";
  }

  return "";
});

/**
 * 清除上一次查询的数据和提示，保留当前输入与服务选择。
 * @returns {void} 无返回值
 */
function clearResult(): void {
  queryError.value = "";
  inputError.value = false;
  feedback.value = "";
  ipResult.value = null;
  dnsResult.value = null;
  query.value = "";
  queryProvider.value = "";
  requestProgress.value = "";
}

/**
 * 填入与查询类型匹配的示例，不直接发送请求。
 * @returns {void} 无返回值
 */
function sample(): void {
  clearResult();
  input.value = isIp.value ? "8.8.8.8" : "example.com";

  if (!isIp.value) {
    type.value = "A";
  }
}

/**
 * 清空地址和查询结果，保留用户选择的服务。
 * @returns {void} 无返回值
 */
function clear(): void {
  clearResult();
  input.value = "";
}

/**
 * 更新输入时移除过期的错误提示，已返回的查询仍保留原地址。
 * @returns {void} 无返回值
 */
function inputChanged(): void {
  queryError.value = "";
  inputError.value = false;
  feedback.value = "";
}

/**
 * 校验地址并查询用户指定的服务，忽略取消后到达的响应和进度。
 * @param currentIp 设为 true 时查询当前公网 IP，默认查询输入的地址。
 * @returns 校验或查询结束后完成，错误保留在查询面板。
 */
async function run(currentIp = false): Promise<void> {
  if (busy.value) {
    return;
  }

  clearResult();
  let address: string;

  const querySource = source.value;

  try {
    if (isIp.value && !currentIp && !input.value.trim()) {
      throw new Error("请输入公网 IP 地址，或使用“查询我的 IP”。");
    }

    // 本地校验通过后才进入加载状态；自动选择也仅发送同一个合法地址或域名。
    address = isIp.value
      ? (currentIp ? "" : normalizePublicIp(input.value))
      : normalizeDnsName(input.value);
  } catch (error) {
    inputError.value = true;
    queryError.value = error instanceof Error ? error.message : "请检查输入。";

    return;
  }

  query.value = isIp.value ? (currentIp ? "当前公网 IP" : input.value.trim()) : `${input.value.trim()} · ${type.value}`;
  const id = ++pending.id;

  const requestController = new AbortController();

  pending.controller = requestController;
  busy.value = true;

  try {

    // 每次切换只尝试界面已列出的服务，取消后旧请求不得更新进度或结果。
    const options: ILookupOptions = {
      signal: requestController.signal,
      onAttempt: ({
        name, index, total
      }) => {
        if (id !== pending.id) {
          return;
        }

        queryProvider.value = name;
        requestProgress.value = `正在查询 ${name}${total > 1 ? `（${index}/${total}）` : ""}`;
      }
    };

    if (isIp.value) {
      const response = await lookupIp(address, querySource, options);

      if (id !== pending.id) {
        return;
      }

      ipResult.value = response.result;
      queryProvider.value = response.provider;

      if (currentIp) {
        input.value = ipResult.value.ip;
      }

      feedback.value = `IP 查询完成，数据来源：${response.provider}。`;
    } else {
      const response = await lookupDns(address, type.value, querySource, options);

      if (id !== pending.id) {
        return;
      }

      dnsResult.value = response.result;
      queryProvider.value = response.provider;
      feedback.value = response.result.status === 0 || response.result.status === 3
        ? `DNS 查询完成，返回 ${response.result.records.length} 条记录，数据来源：${response.provider}。`
        : `${response.provider} 返回 ${response.result.statusName}（${response.result.status}）。`;
    }
  } catch (error) {
    if (id !== pending.id) {
      return;
    }

    queryProvider.value = automaticSource.value ? (providerOptions.value.find(option => {
      return option.value === querySource;
    })?.label || "自动选择") : queryProvider.value;
    queryError.value = error instanceof Error ? error.message : "查询失败，请稍后重试。";
  } finally {
    if (id === pending.id) {
      busy.value = false;
      pending.controller = undefined;
      requestProgress.value = "";
    }
  }
}

/**
 * 先使请求编号失效，再中止网络，避免迟到的响应覆盖新结果。
 * @returns {void} 无返回值
 */
function cancel(): void {
  pending.id++;
  pending.controller?.abort();
  pending.controller = undefined;
  busy.value = false;
  requestProgress.value = "";
  feedback.value = "已取消查询。";
}

/**
 * 将本次服务返回的 IP 地址交给父级复制。
 * @returns {void} 无返回值
 */
function copyIp(): void {
  if (ipResult.value) {
    emit("copy", ipResult.value.ip);
  }
}

/**
 * 按查询类型复制 IP 属性或包含表头的 DNS 记录。
 * @returns {void} 无返回值
 */
function copyResult(): void {
  if (ipResult.value) {
    emit("copy", ipFields.value.map(field => {
      return `${field.label}：${field.value}`;
    }).join("\n"));
  } else if (dnsResult.value?.records.length) {
    emit("copy", [
      "名称\t类型\tTTL（秒）\t记录值",
      ...dnsResult.value.records.map(record => {
        return `${record.name}\t${record.type}\t${record.ttl}\t${record.value}`;
      })
    ].join("\n"));
  }
}

onBeforeUnmount(() => {
  pending.id++;
  pending.controller?.abort();
});
</script>

<template>
  <div class="network-workspace">
    <div class="network-disclosure">
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
        /><path d="M12 11v5m0-8h.01" />
      </svg>
      <div>
        <strong>按需联网查询</strong>
        <p v-if="isIp">
          点击查询才会向所选服务发送请求，服务方会收到您的公网 IP 及指定查询的 IP。结果仅提供近似归属信息。
        </p>
        <p v-else>
          点击查询才会向所选 DNS 服务发送域名及记录类型，服务方会收到您的公网 IP。请勿输入内部或敏感域名。
        </p>
        <p v-if="automaticSource">
          自动选择将按下列顺序尝试服务，成功后立即停止；也可以手动指定服务。免费服务可能受网络及频率限制。
        </p>
        <p v-if="isIp">
          国内优先适合大陆直连网络；海外优先适合海外网络。查询我的 IP 显示所选服务看到的公网出口，代理分流时可能与其他服务不同。
        </p>
        <div class="network-provider-links">
          <span>{{ automaticSource ? '尝试顺序：' : '数据来源：' }}</span>
          <a
            v-for="([key, provider], index) in selectedProviders"
            :key="key"
            :href="provider.documentation"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span v-if="automaticSource">
              {{ index + 1 }}.
            </span>{{ provider.name }}<span class="network-new-window">
              （新窗口）
            </span>
          </a>
        </div>
      </div>
    </div>

    <form
      class="network-form"
      @submit.prevent="run()"
    >
      <div
        class="network-form-grid"
        :class="isIp ? 'network-ip-form' : 'network-dns-form'"
      >
        <label class="network-field">
          <span>{{ isIp ? '公网 IP 地址' : '域名' }}</span>
          <input
            v-model="input"
            type="text"
            class="network-input"
            :placeholder="isIp ? '例如 8.8.8.8 或 IPv6 地址' : '例如 example.com'"
            :maxlength="isIp ? 64 : 253"
            spellcheck="false"
            autocapitalize="off"
            autocomplete="off"
            :aria-invalid="inputError"
            :aria-describedby="inputError ? errorId : hintId"
            :disabled="busy"
            @input="inputChanged"
          />
        </label>
        <template v-if="!isIp">
          <div class="network-field">
            <label for="network-dns-type">
              记录类型
            </label>
            <UiSelect
              id="network-dns-type"
              v-model="type"
              :options="recordTypeOptions"
              label="记录类型"
              :disabled="busy"
              @change="inputChanged"
            />
          </div>
        </template>
        <div class="network-field">
          <label :for="providerId">
            {{ providerLabel }}
          </label>
          <UiSelect
            :id="providerId"
            v-model="source"
            :options="providerOptions"
            :label="providerLabel"
            :disabled="busy"
            @change="inputChanged"
          />
        </div>
      </div>
      <p
        :id="hintId"
        class="network-hint"
      >
        {{ isIp ? '支持 IPv4 和 IPv6。内网、回环与保留地址无法查询外部归属。' : '支持 A、AAAA、CNAME、MX、TXT、NS 等记录。只查询公共 DNS，不访问该网址。' }}
      </p>
      <div class="network-actions">
        <button
          type="submit"
          class="network-btn primary"
          :disabled="busy"
        >
          {{ busy ? '查询中…' : isIp ? '查询 IP' : '查询 DNS' }}
        </button>
        <button
          v-if="isIp"
          type="button"
          class="network-btn"
          :disabled="busy"
          @click="run(true)"
        >
          查询我的 IP
        </button>
        <button
          v-if="busy"
          type="button"
          class="network-btn"
          @click="cancel"
        >
          取消查询
        </button>
        <span class="network-spacer"></span>
        <button
          type="button"
          class="network-btn ghost"
          :disabled="busy"
          @click="sample"
        >
          填入示例
        </button>
        <button
          type="button"
          class="network-btn ghost"
          :disabled="busy || (!input && !hasResult && !queryError && !feedback)"
          @click="clear"
        >
          清空
        </button>
      </div>
      <p
        v-if="queryError"
        :id="errorId"
        class="network-error"
        role="alert"
      >
        {{ queryError }}
      </p>
      <p
        v-else-if="feedback"
        class="network-feedback"
        role="status"
      >
        {{ feedback }}
      </p>
    </form>

    <section
      class="network-results"
      :aria-label="isIp ? 'IP 查询结果' : 'DNS 查询结果'"
      :aria-busy="busy"
    >
      <div class="network-result-heading">
        <div>
          <h3>查询结果</h3>
          <p v-if="query">
            {{ query }}<span v-if="queryProvider">
              · {{ queryProvider }}
            </span>
          </p>
          <p v-else>
            查询结果仅保留在当前页面。
          </p>
        </div>
        <div
          v-if="hasResult"
          class="network-actions"
        >
          <button
            v-if="ipResult"
            type="button"
            class="network-btn"
            @click="copyIp"
          >
            复制 IP
          </button>
          <button
            v-if="ipResult || dnsResult?.records.length"
            type="button"
            class="network-btn"
            @click="copyResult"
          >
            复制结果
          </button>
        </div>
      </div>
      <dl
        v-if="ipResult"
        class="network-ip-grid"
      >
        <div
          v-for="field in ipFields"
          :key="field.label"
          class="network-ip-field"
        >
          <dt>{{ field.label }}</dt>
          <dd>{{ field.value }}</dd>
        </div>
      </dl>
      <template v-else-if="dnsResult">
        <div class="network-meta">
          <span>{{ dnsResult.statusName }}（{{ dnsResult.status }}）</span>
          <span>{{ dnsResult.records.length }} 条应答</span>
          <span v-if="dnsResult.authenticated">
            DNSSEC 已验证
          </span>
        </div>
        <p
          v-if="dnsResult.truncated"
          class="network-error"
          role="status"
        >
          服务报告应答已截断，显示的记录可能不完整。
        </p>
        <p
          v-if="dnsMessage"
          class="network-hint"
        >
          {{ dnsMessage }}
        </p>
        <div
          v-if="dnsResult.records.length > 0"
          class="network-dns-records"
          role="table"
          aria-label="DNS 应答记录"
        >
          <div
            class="network-record-header network-record"
            role="row"
          >
            <span role="columnheader">
              名称
            </span><span role="columnheader">
              类型
            </span><span role="columnheader">
              TTL（秒）
            </span><span role="columnheader">
              记录值
            </span>
          </div>
          <div
            v-for="(record, index) in dnsResult.records"
            :key="index"
            class="network-record"
            role="row"
          >
            <div role="cell">
              <span class="network-mobile-label">
                名称
              </span>{{ record.name }}
            </div>
            <div role="cell">
              <span class="network-mobile-label">
                类型
              </span>{{ record.type }}
            </div>
            <div role="cell">
              <span class="network-mobile-label">
                TTL（秒）
              </span>{{ record.ttl }}
            </div>
            <div role="cell">
              <span class="network-mobile-label">
                记录值
              </span>{{ record.value }}
            </div>
          </div>
        </div>
      </template>
      <div
        v-else
        class="network-empty"
        :role="busy ? 'status' : undefined"
      >
        <svg
          v-if="isIp"
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle
            cx="12"
            cy="12"
            r="9"
          /><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z" />
        </svg>
        <svg
          v-else
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect
            x="3"
            y="4"
            width="18"
            height="6"
            rx="2"
          /><rect
            x="3"
            y="14"
            width="18"
            height="6"
            rx="2"
          /><path d="M7 7h.01M7 17h.01M11 7h6m-6 10h6" />
        </svg>
        <strong>{{ busy ? requestProgress || '正在等待服务响应' : queryError ? '暂无可用结果' : '等待查询' }}</strong>
        <span>{{ busy ? '您可以取消查询，超时后将自动停止。' : isIp ? '查询后会显示公网 IP 及近似归属信息。' : '查询后会显示所选类型的 DNS 应答记录。' }}</span>
      </div>
      <p
        v-if="ipResult"
        class="network-hint"
      >
        归属信息依赖第三方 IP 数据库，不代表精确物理位置。— 表示该服务未提供字段，可手动切换其他服务补充。
      </p>
    </section>
  </div>
</template>

<style scoped>
.network-workspace {
  display: grid;
  gap: 20px;
  min-width: 0;
}

.network-disclosure {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 16px;
  border: 1px solid var(--tool-border);
  border-radius: 10px;
  background: var(--tool-muted);
}

.network-disclosure > div {
  min-width: 0;
  overflow-wrap: anywhere;
}

.network-disclosure svg {
  flex: none;
  margin-top: 1px;
  color: var(--vp-c-brand-1);
}

.network-disclosure strong {
  display: block;
  line-height: var(--ms-form-line-height, 20px);
  font-size: 14px;
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.network-disclosure p {
  margin: 4px 0;
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.network-disclosure a {
  line-height: 1.65;
  font-size: 13px;
  text-decoration: underline;
  color: var(--vp-c-brand-1);
  text-underline-offset: 2px;
}

.network-provider-links {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-text-2);
  gap: 4px 8px;
}

.network-new-window {
  font-size: 12px;
}

.network-form {
  display: grid;
  gap: 12px;
  min-width: 0;
}

.network-form-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}

.network-ip-form {
  grid-template-columns: minmax(0, 2fr) minmax(200px, 1fr);
}

.network-dns-form {
  grid-template-columns: minmax(0, 2fr) minmax(112px, 0.7fr) minmax(200px, 1fr);
}

.network-field {
  display: grid;
  gap: 8px;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.network-input {
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
  background-color: var(--tool-surface);
  width: 100%;
  min-width: 0;
  min-height: var(--ms-form-height, 44px);
  font: 400 14px/var(--ms-form-line-height, 20px) var(--vp-font-family-mono);
  color: var(--vp-c-text-1);
}

input.network-input {
  padding: 8px var(--ms-form-padding, 12px);
}

.network-input::placeholder {
  opacity: 0.8;
  color: var(--vp-c-text-2);
}

.network-input[aria-invalid="true"] {
  border-color: var(--vp-c-danger-1);
}

.network-input:disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.network-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.network-spacer {
  flex: 1;
}

.network-btn {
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
}

.network-btn:hover:not(:disabled) {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.network-btn.primary {
  border-color: transparent;
  background: var(--vp-button-brand-bg);
  color: var(--vp-button-brand-text);
}

.network-btn.primary:hover:not(:disabled) {
  border-color: transparent;
  background: var(--vp-button-brand-hover-bg);
  color: var(--vp-button-brand-hover-text);
}

.network-btn.ghost {
  border-color: transparent;
  background: transparent;
  color: var(--vp-c-text-2);
}

.network-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.network-workspace :is(input, button, a):focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.network-hint,
.network-feedback {
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-text-2);
  overflow-wrap: anywhere;
}

.network-feedback {
  color: var(--vp-c-brand-1);
}

.network-error {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--vp-c-danger-soft);
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-danger-1);
  overflow-wrap: anywhere;
}

.network-results {
  display: grid;
  padding: 18px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-radius-lg, 14px);
  background: var(--tool-muted);
  min-width: 0;
  gap: 14px;
}

.network-result-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  overflow-wrap: anywhere;
}

.network-result-heading > div {
  min-width: 0;
}

.network-result-heading .network-btn {
  padding: 5px 10px;
  min-height: var(--ms-form-compact-height, 32px);
  font-size: 12px;
}

.network-result-heading h3 {
  font-size: 17px;
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.network-result-heading p {
  margin-top: 4px;
  line-height: 1.6;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.network-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 20px 10px;
  min-height: 164px;
  line-height: 1.65;
  font-size: 13px;
  text-align: center;
  color: var(--vp-c-text-2);
  gap: 8px;
}

.network-empty svg {
  color: var(--vp-c-brand-1);
}

.network-empty strong {
  font-size: 15px;
  color: var(--vp-c-text-1);
}

.network-ip-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin: 0;
  padding: 0;
  gap: 8px;
}

.network-ip-field {
  display: grid;
  padding: 12px;
  border: 1px solid var(--tool-border);
  border-radius: 8px;
  background: var(--tool-surface);
  min-width: 0;
  gap: 5px;
}

.network-ip-field:first-child {
  grid-column: 1 / -1;
}

.network-ip-field dt {
  line-height: 1.5;
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.network-ip-field dd {
  margin: 0;
  line-height: 1.6;
  font-size: 14px;
  font-weight: 550;
  color: var(--vp-c-text-1);
  overflow-wrap: anywhere;
}

.network-ip-field:first-child dd {
  font-family: var(--vp-font-family-mono);
  font-size: 19px;
}

.network-meta {
  display: flex;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--vp-c-text-2);
  gap: 8px;
}

.network-meta span {
  padding: 4px 8px;
  border: 1px solid var(--tool-border);
  border-radius: 6px;
  background: var(--tool-surface);
}

.network-dns-records {
  border: 1px solid var(--tool-border);
  border-radius: 10px;
  background: var(--tool-surface);
  min-width: 0;
  overflow: hidden;
}

.network-record {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(58px, 0.5fr) minmax(65px, 0.65fr) minmax(0, 2fr);
  align-items: start;
  padding: 11px 12px;
  line-height: 1.6;
  font-family: var(--vp-font-family-mono);
  font-size: 13px;
  color: var(--vp-c-text-1);
  gap: 10px;
}

.network-record > div {
  min-width: 0;
  overflow-wrap: anywhere;
}

.network-record + .network-record {
  border-top: 1px solid var(--tool-border);
}

.network-record-header {
  background: var(--tool-muted);
  font-family: inherit;
  font-size: 12px;
  font-weight: 650;
  color: var(--vp-c-text-2);
}

.network-mobile-label {
  display: none;
}

@media (max-width: 760px) {
  .network-dns-form {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
  }

  .network-dns-form .network-field:first-child {
    grid-column: 1 / -1;
  }

  .network-input {
    font-size: 16px;
  }

  .network-record-header {
    display: none;
  }

  .network-record {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px 10px;
  }

  .network-record > div:first-child,
  .network-record > div:last-child {
    grid-column: 1 / -1;
  }

  .network-mobile-label {
    display: block;
    line-height: 1.7;
    font-family: var(--vp-font-family-base);
    font-size: 12px;
    font-weight: 400;
    color: var(--vp-c-text-2);
  }
}

@media (max-width: 480px) {
  .network-workspace {
    gap: 16px;
  }

  .network-results,
  .network-disclosure {
    padding: 12px;
  }

  .network-spacer {
    display: none;
  }

  .network-ip-grid,
  .network-ip-form,
  .network-dns-form {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px), (pointer: coarse) {
  .network-result-heading .network-btn {
    min-height: var(--ms-form-height, 44px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .network-btn {
    transition: none;
  }
}
</style>
