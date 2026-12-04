<script setup lang="ts">
/**
 * IP / DNS 查询共用界面，通过 kind 区分输入校验、服务来源和结果格式。
 * 仅表单提交时联网；每次请求分配编号，取消后旧请求的异步回调不能覆盖当前状态。
 */
import { computed, onBeforeUnmount, ref } from 'vue';
import UiSelect from '../UiSelect.vue';
import {
  IP_SOURCES, DNS_SOURCES, DNS_TYPES,
  normalizePublicIp, normalizeDnsName, lookupIp, lookupDns, lookupIpSourceKeys, parseIpLookup, parseDnsLookup
} from './network-lookup.mjs';

type QuerySource = 'auto' | 'auto-overseas' | keyof typeof IP_SOURCES | keyof typeof DNS_SOURCES;
const props = defineProps<{ kind: 'ip' | 'dns' }>();
const emit = defineEmits<{ copy: [value: string] }>();
const isIp = computed(() => props.kind === 'ip');
const hintId = computed(() => `network-${props.kind}-hint`);
const errorId = computed(() => `network-${props.kind}-error`);
const input = ref('');
const type = ref('A');
const source = ref<QuerySource>('auto');
const sources = computed(() => Object.entries(isIp.value ? IP_SOURCES : DNS_SOURCES));
const recordTypeOptions = DNS_TYPES.map(value => ({ value, label: value }));
const providerOptions = computed(() => [
  { value: 'auto', label: isIp.value ? '自动选择（国内优先）' : '自动选择' },
  ...(isIp.value ? [{ value: 'auto-overseas', label: '自动选择（海外优先）' }] : []),
  ...sources.value.map(([value, resolver]) => ({ value, label: resolver.name }))
]);
const providerLabel = computed(() => isIp.value ? 'IP 服务' : 'DNS 服务');
const providerId = computed(() => `network-${props.kind}-source`);
const automaticSource = computed(() => source.value === 'auto' || source.value === 'auto-overseas');
// 提示面板使用与实际查询相同的顺序，避免用户选择海外优先后仍展示国内服务在前。
const selectedProviders = computed(() => isIp.value
  ? lookupIpSourceKeys(source.value).map(key => [key, IP_SOURCES[key as keyof typeof IP_SOURCES]] as const)
  : source.value === 'auto' ? sources.value : sources.value.filter(([key]) => key === source.value));
const requestProgress = ref('');
const busy = ref(false);
const error = ref('');
const inputError = ref(false);
const feedback = ref('');
const query = ref('');
const queryProvider = ref('');
const ipResult = ref<ReturnType<typeof parseIpLookup> | null>(null);
const dnsResult = ref<ReturnType<typeof parseDnsLookup> | null>(null);
const hasResult = computed(() => Boolean(ipResult.value || dnsResult.value));
let controller: AbortController | undefined;
let requestId = 0;

const ipFields = computed(() => ipResult.value ? [
  { label: 'IP 地址', value: ipResult.value.ip },
  { label: '国家 / 地区', value: ipResult.value.country },
  { label: '省 / 州', value: ipResult.value.region },
  { label: '城市', value: ipResult.value.city },
  { label: '所属网络 / 运营组织', value: ipResult.value.company },
  { label: 'ASN', value: ipResult.value.asn },
  { label: '时区', value: ipResult.value.timezone }
] : []);
const dnsMessage = computed(() => {
  const result = dnsResult.value;
  if (!result) return '';
  if (result.status === 3) return '该域名不存在（NXDOMAIN）。请检查域名后重新查询。';
  if (result.status !== 0) return `DNS 服务返回 ${result.statusName}，未能完成解析。可稍后重试或切换服务。`;
  if (!result.records.length) return '域名没有返回所选类型的记录。可尝试选择另一种记录类型。';
  return '';
});
function clearResult() {
  error.value = '';
  inputError.value = false;
  feedback.value = '';
  ipResult.value = null;
  dnsResult.value = null;
  query.value = '';
  queryProvider.value = '';
  requestProgress.value = '';
}
function sample() {
  clearResult();
  input.value = isIp.value ? '8.8.8.8' : 'example.com';
  if (!isIp.value) type.value = 'A';
}
function clear() {
  clearResult();
  input.value = '';
}
function inputChanged() {
  error.value = '';
  inputError.value = false;
  feedback.value = '';
}
async function run(currentIp = false) {
  if (busy.value) return;
  clearResult();
  let address: string;
  const querySource = source.value;
  try {
    if (isIp.value && !currentIp && !input.value.trim()) throw new Error('请输入公网 IP 地址，或使用“查询我的 IP”。');
    // 本地校验通过后才进入加载状态；自动选择也仅发送同一个合法地址或域名。
    address = isIp.value
      ? (currentIp ? '' : normalizePublicIp(input.value))
      : normalizeDnsName(input.value);
  } catch (err) {
    inputError.value = true;
    error.value = err instanceof Error ? err.message : '请检查输入。';
    return;
  }
  query.value = isIp.value ? (currentIp ? '当前公网 IP' : input.value.trim()) : `${input.value.trim()} · ${type.value}`;
  const id = ++requestId;
  const requestController = new AbortController();
  controller = requestController;
  busy.value = true;
  try {
    // 每次切换只尝试界面已列出的服务，取消后旧请求不得更新进度或结果。
    const options = {
      signal: requestController.signal,
      onAttempt: ({ name, index, total }: { name: string; index: number; total: number }) => {
        if (id !== requestId) return;
        queryProvider.value = name;
        requestProgress.value = `正在查询 ${name}${total > 1 ? `（${index}/${total}）` : ''}`;
      }
    };
    if (isIp.value) {
      const response = await lookupIp(address, querySource, options);
      if (id !== requestId) return;
      ipResult.value = response.result;
      queryProvider.value = response.provider;
      if (currentIp) input.value = ipResult.value.ip;
      feedback.value = `IP 查询完成，数据来源：${response.provider}。`;
    } else {
      const response = await lookupDns(address, type.value, querySource, options);
      if (id !== requestId) return;
      dnsResult.value = response.result;
      queryProvider.value = response.provider;
      feedback.value = response.result.status === 0 || response.result.status === 3
        ? `DNS 查询完成，返回 ${response.result.records.length} 条记录，数据来源：${response.provider}。`
        : `${response.provider} 返回 ${response.result.statusName}（${response.result.status}）。`;
    }
  } catch (err) {
    if (id !== requestId) return;
    queryProvider.value = automaticSource.value ? (providerOptions.value.find(option => option.value === querySource)?.label || '自动选择') : queryProvider.value;
    error.value = err instanceof Error ? err.message : '查询失败，请稍后重试。';
  } finally {
    if (id === requestId) {
      busy.value = false;
      controller = undefined;
      requestProgress.value = '';
    }
  }
}
// 先使请求编号失效，再中止网络；即使响应恰好返回，也不会写入已取消结果。
function cancel() {
  requestId++;
  controller?.abort();
  controller = undefined;
  busy.value = false;
  requestProgress.value = '';
  feedback.value = '已取消查询。';
}
function copyIp() {
  if (ipResult.value) emit('copy', ipResult.value.ip);
}
function copyResult() {
  if (ipResult.value) {
    emit('copy', ipFields.value.map(field => `${field.label}：${field.value}`).join('\n'));
  } else if (dnsResult.value?.records.length) {
    emit('copy', ['名称\t类型\tTTL（秒）\t记录值', ...dnsResult.value.records.map(record => `${record.name}\t${record.type}\t${record.ttl}\t${record.value}`)].join('\n'));
  }
}
onBeforeUnmount(() => {
  requestId++;
  controller?.abort();
});
</script>

<template>
  <div class="network-workspace">
    <div class="network-disclosure">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></svg>
      <div>
        <strong>按需联网查询</strong>
        <p v-if="isIp">点击查询才会向所选服务发送请求，服务方会收到您的公网 IP 及指定查询的 IP。结果仅提供近似归属信息。</p>
        <p v-else>点击查询才会向所选 DNS 服务发送域名及记录类型，服务方会收到您的公网 IP。请勿输入内部或敏感域名。</p>
        <p v-if="automaticSource">自动选择将按下列顺序尝试服务，成功后立即停止；也可以手动指定服务。免费服务可能受网络及频率限制。</p>
        <p v-if="isIp">国内优先适合大陆直连网络；海外优先适合海外网络。查询我的 IP 显示所选服务看到的公网出口，代理分流时可能与其他服务不同。</p>
        <div class="network-provider-links">
          <span>{{ automaticSource ? '尝试顺序：' : '数据来源：' }}</span>
          <a v-for="([key, provider], index) in selectedProviders" :key="key" :href="provider.documentation" target="_blank" rel="noopener noreferrer"><span v-if="automaticSource">{{ index + 1 }}. </span>{{ provider.name }}<span class="network-new-window">（新窗口）</span></a>
        </div>
      </div>
    </div>

    <form class="network-form" @submit.prevent="run()">
      <div class="network-form-grid" :class="isIp ? 'network-ip-form' : 'network-dns-form'">
        <label class="network-field">
          <span>{{ isIp ? '公网 IP 地址' : '域名' }}</span>
          <input v-model="input" type="text" class="network-input" :placeholder="isIp ? '例如 8.8.8.8 或 IPv6 地址' : '例如 example.com'" :maxlength="isIp ? 64 : 253" spellcheck="false" autocapitalize="off" autocomplete="off" :aria-invalid="inputError" :aria-describedby="inputError ? errorId : hintId" :disabled="busy" @input="inputChanged"/>
        </label>
        <template v-if="!isIp">
          <div class="network-field">
            <label for="network-dns-type">记录类型</label>
            <UiSelect id="network-dns-type" v-model="type" :options="recordTypeOptions" label="记录类型" :disabled="busy" @change="inputChanged" />
          </div>
        </template>
        <div class="network-field">
          <label :for="providerId">{{ providerLabel }}</label>
          <UiSelect :id="providerId" v-model="source" :options="providerOptions" :label="providerLabel" :disabled="busy" @change="inputChanged" />
        </div>
      </div>
      <p :id="hintId" class="network-hint">{{ isIp ? '支持 IPv4 和 IPv6。内网、回环与保留地址无法查询外部归属。' : '支持 A、AAAA、CNAME、MX、TXT、NS 等记录。只查询公共 DNS，不访问该网址。' }}</p>
      <div class="network-actions">
        <button type="submit" class="network-btn primary" :disabled="busy">{{ busy ? '查询中…' : isIp ? '查询 IP' : '查询 DNS' }}</button>
        <button v-if="isIp" type="button" class="network-btn" :disabled="busy" @click="run(true)">查询我的 IP</button>
        <button v-if="busy" type="button" class="network-btn" @click="cancel">取消查询</button>
        <span class="network-spacer"/>
        <button type="button" class="network-btn ghost" :disabled="busy" @click="sample">填入示例</button>
        <button type="button" class="network-btn ghost" :disabled="busy || (!input && !hasResult && !error && !feedback)" @click="clear">清空</button>
      </div>
      <p v-if="error" :id="errorId" class="network-error" role="alert">{{ error }}</p>
      <p v-else-if="feedback" class="network-feedback" role="status">{{ feedback }}</p>
    </form>

    <section class="network-results" :aria-label="isIp ? 'IP 查询结果' : 'DNS 查询结果'" :aria-busy="busy">
      <div class="network-result-heading">
        <div>
          <h3>查询结果</h3>
          <p v-if="query">{{ query }}<span v-if="queryProvider"> · {{ queryProvider }}</span></p>
          <p v-else>查询结果仅保留在当前页面。</p>
        </div>
        <div v-if="hasResult" class="network-actions">
          <button v-if="ipResult" type="button" class="network-btn" @click="copyIp">复制 IP</button>
          <button v-if="ipResult || dnsResult?.records.length" type="button" class="network-btn" @click="copyResult">复制结果</button>
        </div>
      </div>
      <dl v-if="ipResult" class="network-ip-grid">
        <div v-for="field in ipFields" :key="field.label" class="network-ip-field">
          <dt>{{ field.label }}</dt>
          <dd>{{ field.value }}</dd>
        </div>
      </dl>
      <template v-else-if="dnsResult">
        <div class="network-meta">
          <span>{{ dnsResult.statusName }}（{{ dnsResult.status }}）</span>
          <span>{{ dnsResult.records.length }} 条应答</span>
          <span v-if="dnsResult.authenticated">DNSSEC 已验证</span>
        </div>
        <p v-if="dnsResult.truncated" class="network-error" role="status">服务报告应答已截断，显示的记录可能不完整。</p>
        <p v-if="dnsMessage" class="network-hint">{{ dnsMessage }}</p>
        <div v-if="dnsResult.records.length" class="network-dns-records" role="table" aria-label="DNS 应答记录">
          <div class="network-record-header network-record" role="row">
            <span role="columnheader">名称</span><span role="columnheader">类型</span><span role="columnheader">TTL（秒）</span><span role="columnheader">记录值</span>
          </div>
          <div v-for="(record, index) in dnsResult.records" :key="index" class="network-record" role="row">
            <div role="cell"><span class="network-mobile-label">名称</span>{{ record.name }}</div>
            <div role="cell"><span class="network-mobile-label">类型</span>{{ record.type }}</div>
            <div role="cell"><span class="network-mobile-label">TTL（秒）</span>{{ record.ttl }}</div>
            <div role="cell"><span class="network-mobile-label">记录值</span>{{ record.value }}</div>
          </div>
        </div>
      </template>
      <div v-else class="network-empty" :role="busy ? 'status' : undefined">
        <svg v-if="isIp" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z"/></svg>
        <svg v-else width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 7h.01M7 17h.01M11 7h6m-6 10h6"/></svg>
        <strong>{{ busy ? requestProgress || '正在等待服务响应' : error ? '暂无可用结果' : '等待查询' }}</strong>
        <span>{{ busy ? '您可以取消查询，超时后将自动停止。' : isIp ? '查询后会显示公网 IP 及近似归属信息。' : '查询后会显示所选类型的 DNS 应答记录。' }}</span>
      </div>
      <p v-if="ipResult" class="network-hint">归属信息依赖第三方 IP 数据库，不代表精确物理位置。— 表示该服务未提供字段，可手动切换其他服务补充。</p>
    </section>
  </div>
</template>

<style scoped>
.network-workspace { display: grid; gap: 20px; min-width: 0; }
.network-disclosure { display: flex; align-items: flex-start; gap: 8px; padding: 16px; border: 1px solid var(--tool-border); border-radius: 10px; background: var(--tool-muted); }
.network-disclosure > div { min-width: 0; overflow-wrap: anywhere; }
.network-disclosure svg { flex: none; margin-top: 1px; color: var(--vp-c-brand-1); }
.network-disclosure strong { display: block; color: var(--vp-c-text-1); font-size: 14px; line-height: var(--ms-form-line-height, 20px); font-weight: 650; }
.network-disclosure p { margin: 4px 0; font-size: 13px; line-height: 1.65; color: var(--vp-c-text-2); }
.network-disclosure a { font-size: 13px; line-height: 1.65; color: var(--vp-c-brand-1); text-decoration: underline; text-underline-offset: 2px; }
.network-provider-links { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 8px; font-size: 13px; line-height: 1.65; color: var(--vp-c-text-2); }
.network-new-window { font-size: 12px; }
.network-form { display: grid; gap: 12px; min-width: 0; }
.network-form-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.network-ip-form { grid-template-columns: minmax(0, 2fr) minmax(200px, 1fr); }
.network-dns-form { grid-template-columns: minmax(0, 2fr) minmax(112px, .7fr) minmax(200px, 1fr); }
.network-field { display: grid; gap: 8px; min-width: 0; font-size: 14px; font-weight: 600; color: var(--vp-c-text-1); }
.network-input { width: 100%; min-width: 0; min-height: var(--ms-form-height, 44px); border: 1px solid var(--tool-border); border-radius: var(--ms-form-radius, 8px); background-color: var(--tool-surface); color: var(--vp-c-text-1); font: 400 14px/var(--ms-form-line-height, 20px) var(--vp-font-family-mono); box-sizing: border-box; }
input.network-input { padding: 8px var(--ms-form-padding, 12px); }
.network-input::placeholder { color: var(--vp-c-text-2); opacity: .8; }
.network-input[aria-invalid='true'] { border-color: var(--vp-c-danger-1); }
.network-input:disabled { opacity: .7; cursor: not-allowed; }
.network-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.network-spacer { flex: 1; }
.network-btn { display: inline-flex; align-items: center; justify-content: center; min-height: var(--ms-form-height, 44px); padding: 8px 14px; border: 1px solid var(--tool-border); border-radius: var(--ms-form-radius, 8px); background: var(--tool-surface); color: var(--vp-c-text-1); font-size: 13px; line-height: var(--ms-form-line-height, 20px); font-weight: 600; cursor: pointer; white-space: nowrap; transition: color 150ms, background-color 150ms, border-color 150ms; }
.network-btn:hover:not(:disabled) { color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); border-color: var(--vp-c-brand-1); }
.network-btn.primary { color: var(--vp-button-brand-text); background: var(--vp-button-brand-bg); border-color: transparent; }
.network-btn.primary:hover:not(:disabled) { color: var(--vp-button-brand-hover-text); background: var(--vp-button-brand-hover-bg); border-color: transparent; }
.network-btn.ghost { color: var(--vp-c-text-2); background: transparent; border-color: transparent; }
.network-btn:disabled { opacity: .5; cursor: not-allowed; }
.network-workspace :is(input,button,a):focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.network-hint, .network-feedback { font-size: 13px; line-height: 1.65; color: var(--vp-c-text-2); overflow-wrap: anywhere; }
.network-feedback { color: var(--vp-c-brand-1); }
.network-error { padding: 10px 12px; border-radius: 8px; background: var(--vp-c-danger-soft); color: var(--vp-c-danger-1); font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
.network-results { display: grid; min-width: 0; gap: 14px; padding: 18px; border: 1px solid var(--tool-border); border-radius: var(--ms-radius-lg, 14px); background: var(--tool-muted); }
.network-result-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; overflow-wrap: anywhere; }
.network-result-heading > div { min-width: 0; }
.network-result-heading .network-btn { min-height: var(--ms-form-compact-height, 32px); padding: 5px 10px; font-size: 12px; }
.network-result-heading h3 { font-size: 17px; font-weight: 650; color: var(--vp-c-text-1); }
.network-result-heading p { margin-top: 4px; color: var(--vp-c-text-2); font-size: 13px; line-height: 1.6; }
.network-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 164px; padding: 20px 10px; text-align: center; color: var(--vp-c-text-2); font-size: 13px; line-height: 1.65; }
.network-empty svg { color: var(--vp-c-brand-1); }
.network-empty strong { color: var(--vp-c-text-1); font-size: 15px; }
.network-ip-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 8px; padding: 0; margin: 0; }
.network-ip-field { display: grid; gap: 5px; min-width: 0; padding: 12px; border: 1px solid var(--tool-border); border-radius: 8px; background: var(--tool-surface); }
.network-ip-field:first-child { grid-column: 1 / -1; }
.network-ip-field dt { color: var(--vp-c-text-2); font-size: 12px; line-height: 1.5; }
.network-ip-field dd { margin: 0; color: var(--vp-c-text-1); font-size: 14px; line-height: 1.6; font-weight: 550; overflow-wrap: anywhere; }
.network-ip-field:first-child dd { font-size: 19px; font-family: var(--vp-font-family-mono); }
.network-meta { display: flex; gap: 8px; flex-wrap: wrap; color: var(--vp-c-text-2); font-size: 12px; }
.network-meta span { padding: 4px 8px; border-radius: 6px; border: 1px solid var(--tool-border); background: var(--tool-surface); }
.network-dns-records { min-width: 0; border: 1px solid var(--tool-border); border-radius: 10px; background: var(--tool-surface); overflow: hidden; }
.network-record { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(58px, .5fr) minmax(65px, .65fr) minmax(0, 2fr); align-items: start; gap: 10px; padding: 11px 12px; font-size: 13px; font-family: var(--vp-font-family-mono); line-height: 1.6; color: var(--vp-c-text-1); }
.network-record > div { min-width: 0; overflow-wrap: anywhere; }
.network-record + .network-record { border-top: 1px solid var(--tool-border); }
.network-record-header { background: var(--tool-muted); font-family: inherit; font-weight: 650; color: var(--vp-c-text-2); font-size: 12px; }
.network-mobile-label { display: none; }
@media (max-width: 760px) {
  .network-dns-form { grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); }
  .network-dns-form .network-field:first-child { grid-column: 1 / -1; }
  .network-input { font-size: 16px; }
  .network-record-header { display: none; }
  .network-record { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px 10px; }
  .network-record > div:first-child, .network-record > div:last-child { grid-column: 1 / -1; }
  .network-mobile-label { display: block; color: var(--vp-c-text-2); font-size: 12px; font-weight: 400; line-height: 1.7; font-family: var(--vp-font-family-base); }
}
@media (max-width: 480px) {
  .network-workspace { gap: 16px; }
  .network-results, .network-disclosure { padding: 12px; }
  .network-spacer { display: none; }
  .network-ip-grid, .network-ip-form, .network-dns-form { grid-template-columns: minmax(0,1fr); }
}
@media (max-width: 640px), (pointer: coarse) { .network-result-heading .network-btn { min-height: var(--ms-form-height, 44px); } }
@media (prefers-reduced-motion: reduce) { .network-btn { transition: none; } }
</style>
