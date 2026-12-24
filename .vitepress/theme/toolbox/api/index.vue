<script setup lang="ts">

/** 接口调试工具只在用户点击发送按钮时调用目标接口，不使用代理或保存请求配置。 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref
} from "vue";

import {
  withBase
} from "vitepress";

import UiSelect from "../../UiSelect.vue";
import type {
  IApiInputError,
  IApiRequest,
  IApiResponse,
  TApiBodyFormat,
  TApiField,
  TApiMethod
} from "./utils/api-request.ts";
import type {
  IQueryParam
} from "../utils/url-query.ts";
import {
  API_METHODS,
  API_TIMEOUT_OPTIONS,
  MAX_API_URL_LENGTH,
  MAX_API_ROWS,
  MAX_API_KEY_LENGTH,
  MAX_API_VALUE_LENGTH,
  MAX_API_BODY_BYTES,
  MAX_API_RESPONSE_BYTES,
  apiMethodAllowsBody,
  buildApiRequest,
  sendApiRequest,
  formatApiResponse
} from "./utils/api-request.ts";

const emit = defineEmits<{ copy: [value: string] }>();

type TRow = IQueryParam & { id: number };
type TRequestTab = Exclude<TApiField, "url">;
const methodOptions = API_METHODS.map(value => {
  return {
    value,
    label: value
  };
});

const timeoutOptions = API_TIMEOUT_OPTIONS.map(value => {
  return {
    value,
    label: `${value / 1000} 秒`
  };
});

const bodyFormatOptions = [
  {
    value: "none",
    label: "无请求体"
  },
  {
    value: "json",
    label: "JSON (application/json)"
  },
  {
    value: "text",
    label: "纯文本 (text/plain)"
  }
] as const;

const rowId = ref(0);

/**
 * 为每个参数或请求头分配独立编号，删除其他行不会复用已有输入框。
 * @returns 保留 Vue 列表键和输入框定位所需编号的空白行。
 */
function newRow(): TRow {
  return {
    id: ++rowId.value,
    key: "",
    value: ""
  };
}

const method = ref<TApiMethod>("GET");

const url = ref("");

const params = ref<TRow[]>([
  newRow()
]);

const headers = ref<TRow[]>([
  newRow()
]);

const bodyFormat = ref<TApiBodyFormat>("none");

const body = ref("");

const timeoutMs = ref(30_000);

const requestTab = ref<TRequestTab>("params");

const responseTab = ref<"body" | "headers">("body");

const responseMode = ref<"pretty" | "raw">("pretty");

const busy = ref(false);

const submittedMethod = ref("");

const response = ref<IApiResponse | null>(null);

const requestError = ref("");

const errorField = ref("");

const errorRow = ref<number | null>(null);

const message = ref("");

// 请求编号和对应的中止控制器只用于异步任务，不参与模板渲染。
const pending: {
  id: number;
  controller?: AbortController;
} = {
  id: 0
};

const allowsBody = computed(() => {
  return apiMethodAllowsBody(method.value);
});

/**
 * 统计实际填写过的行，以便标签在切换后仍显示未填完的条目。
 * @param rows 请求头或查询参数的全部编辑行。
 * @returns 至少填写了名称或值的行数。
 */
function countRows(rows: TRow[]): number {
  return rows.filter(row => {
    return row.key || row.value;
  }).length;
}

const paramCount = computed(() => {
  return countRows(params.value);
});

const headerCount = computed(() => {
  return countRows(headers.value);
});

const bodyBytes = computed(() => {
  return new TextEncoder().encode(body.value).byteLength;
});

const currentRows = computed(() => {
  return (requestTab.value === "headers" ? headers : params).value;
});

const rowLabel = computed(() => {
  return (requestTab.value === "headers" ? "请求头" : "查询参数");
});

const prettyResponse = computed(() => {
  return (response.value ? formatApiResponse(response.value) : {
    text: "",
    formatted: false
  });
});

const visibleBody = computed(() => {
  return (responseMode.value === "pretty" ? prettyResponse.value.text : response.value?.body ?? "");
});

const responseNotice = computed(() => {
  return (response.value?.binary
    ? `该响应为非文本类型${response.value.contentType ? `（${response.value.contentType}）` : ""}，仅显示状态和响应头。`
    : (response.value?.truncated ? `正文超过 ${MAX_API_RESPONSE_BYTES / 1024} KiB，仅展示已读取的部分。` : ""));
});

const statusDescription = computed(() => {
  return (response.value ? `${response.value.status}${response.value.statusText ? ` ${response.value.statusText}` : ""}` : "");
});

const responseSize = computed(() => {
  if (!response.value) {
    return "—";
  }

  if (response.value.binary) {
    const length = response.value.contentLength;

    return length && (/^\d+$/).test(length) ? `${Number(length).toLocaleString("zh-CN")} B（Content-Length）` : "未读取正文";
  }

  return `${response.value.byteLength.toLocaleString("zh-CN")} B${response.value.truncated ? "（预览）" : ""}`;
});

/**
 * 用户修改请求后清除过期的校验位置和提示，保留已返回的响应。
 * @returns {void} 无返回值
 */
function clearFeedback(): void {
  requestError.value = "";
  errorField.value = "";
  errorRow.value = null;
  message.value = "";
}

/**
 * 切换请求配置面板，保留其他面板中尚未发送的输入。
 * @param tab 当前需要展示的配置项。
 * @returns {void} 无返回值
 */
function chooseRequestTab(tab: TRequestTab): void {
  requestTab.value = tab;
}

/**
 * 展开对应的配置面板，等待 DOM 更新后将焦点移至首个错误输入框。
 * @param field 请求构建器返回的错误字段。
 * @returns {void} 无返回值
 */
function selectErrorField(field: string): void {
  if ([
    "params",
    "headers",
    "body"
  ].includes(field)) {
    requestTab.value = field as TRequestTab;
  }

  if (field === "url") {
    void nextTick(() => {
      return document.querySelector<HTMLInputElement>("#api-tool-url")?.focus();
    });
  }

  if ((field === "params" || field === "headers") && errorRow.value !== null) {
    const invalidRow = currentRows.value[errorRow.value];

    if (invalidRow) {
      void nextTick(() => {
        return document.querySelector<HTMLInputElement>(`#api-row-key-${invalidRow.id}`)?.focus();
      });
    }
  }

  if (field === "body") {
    void nextTick(() => {
      return document.querySelector<HTMLTextAreaElement>("#api-tool-body")?.focus();
    });
  }
}

/**
 * 在行数限制内追加空白输入框，并聚焦新行的名称。
 * @returns {void} 无返回值
 */
function addRow(): void {
  if (busy.value || currentRows.value.length >= MAX_API_ROWS) {
    return;
  }

  const row = newRow();

  currentRows.value.push(row);
  void nextTick(() => {
    return document.querySelector<HTMLInputElement>(`#api-row-key-${row.id}`)?.focus();
  });
}

/**
 * 删除指定行，优先聚焦下一行，列表为空时聚焦新增按钮。
 * @param id 编辑行的稳定编号。
 * @returns {void} 无返回值
 */
function removeRow(id: number): void {
  const rows = currentRows.value;

  const index = rows.findIndex(row => {
    return row.id === id;
  });

  if (index === -1 || busy.value) {
    return;
  }

  rows.splice(index, 1);
  const focusId = rows[Math.min(index, rows.length - 1)]?.id;

  void nextTick(() => {
    return document.querySelector<HTMLElement>(focusId ? `#api-row-key-${focusId}` : "#api-add-row")?.focus();
  });
  clearFeedback();
}

/**
 * 重置请求参数、响应和界面状态，发送期间禁止清空。
 * @returns {void} 无返回值
 */
function reset(): void {
  if (busy.value) {
    return;
  }

  method.value = "GET";
  url.value = "";
  params.value = [
    newRow()
  ];
  headers.value = [
    newRow()
  ];
  bodyFormat.value = "none";
  body.value = "";
  timeoutMs.value = 30_000;
  requestTab.value = "params";
  response.value = null;
  submittedMethod.value = "";
  responseTab.value = "body";
  responseMode.value = "pretty";
  clearFeedback();
}

/**
 * 填入当前站点的静态示例地址，等待用户主动发送。
 * @returns {void} 无返回值
 */
function sample(): void {
  if (busy.value) {
    return;
  }

  reset();

  // 同站点静态 JSON 不依赖第三方服务，可直接验证接口工具；填入示例不发送请求。
  url.value = new URL(withBase("/toolbox-api-example.json"), window.location.origin).href;
  message.value = "已填入本站 JSON 示例，点击“发送请求”查看响应。";
}

/**
 * 先校验输入，再发送单次请求，只有编号仍匹配的任务可以更新结果。
 * @returns 校验结束或请求处理完毕后完成，校验及网络错误显示在界面中。
 */
async function send(): Promise<void> {
  if (busy.value) {
    return;
  }

  clearFeedback();
  let request: IApiRequest;

  try {
    request = buildApiRequest({
      url: url.value,
      method: method.value,
      params: params.value,
      headers: headers.value,
      bodyFormat: bodyFormat.value,
      body: body.value
    }, {
      pageProtocol: window.location.protocol
    });
  } catch (error) {

    // 本次请求因配置无效未发送，不应把上次成功响应误显示为本次结果。
    response.value = null;
    submittedMethod.value = "";
    const invalid = error as IApiInputError;

    requestError.value = invalid.message || "请检查请求配置。";
    errorField.value = invalid.field || "url";
    errorRow.value = invalid.rowIndex ?? null;
    selectErrorField(errorField.value);

    return;
  }

  const id = ++pending.id;

  pending.controller = new AbortController();
  const {
    signal
  } = pending.controller;

  busy.value = true;
  response.value = null;
  responseTab.value = "body";
  responseMode.value = "pretty";
  submittedMethod.value = request.method;

  try {
    const result = await sendApiRequest(request, {
      signal,
      timeoutMs: timeoutMs.value
    });

    if (id !== pending.id) {
      return;
    }

    // 非 2xx 仍是有效 HTTP 响应，用户应当看到错误状态和响应正文。
    response.value = result;
  } catch (error) {
    if (id !== pending.id) {
      return;
    }

    requestError.value = error instanceof Error ? error.message : "请求失败，请检查网络。";
    errorField.value = "network";
  } finally {
    if (id === pending.id) {
      busy.value = false;
      pending.controller = undefined;
    }
  }
}

/**
 * 先使请求编号失效，再中止等待，避免旧响应覆盖新请求。
 * @returns {void} 无返回值
 */
function cancel(): void {
  if (!busy.value) {
    return;
  }

  // 使旧响应失效，避免取消后迟到的响应覆盖后续请求。
  pending.id++;
  pending.controller?.abort();
  pending.controller = undefined;
  busy.value = false;
  clearFeedback();
  message.value = "已取消等待响应。请求可能已到达服务端，请根据接口实际状态判断是否重试。";
}

/**
 * 复制当前可见的原始或格式化正文。
 * @returns {void} 无返回值
 */
function copyBody(): void {
  if (visibleBody.value) {
    emit("copy", visibleBody.value);
  }
}

/**
 * 按原始顺序逐行复制响应头，保留重复字段。
 * @returns {void} 无返回值
 */
function copyHeaders(): void {
  if (response.value?.headers.length) {
    emit("copy", response.value.headers.map(([
      key,
      value
    ]) => {
      return `${key}: ${value}`;
    }).join("\n"));
  }
}

onBeforeUnmount(() => {
  pending.id++;
  pending.controller?.abort();
});
</script>

<template>
  <div class="api-workspace">
    <div class="api-disclosure">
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
      <div><strong>浏览器接口调用</strong><p>请求仅在点击“发送请求”时直接发送至填写的地址。目标服务须允许跨域访问（CORS）；不会自动携带 Cookie、代理请求或保存请求配置。请仅调用您有权限使用的接口。</p></div>
    </div>

    <section
      class="api-card"
      aria-labelledby="api-config-heading"
    >
      <header class="api-section-heading">
        <h3 id="api-config-heading">
          请求配置
        </h3>
        <div class="api-actions">
          <button
            type="button"
            class="api-btn compact ghost"
            :disabled="busy"
            @click="sample"
          >
            填入示例
          </button>
          <button
            type="button"
            class="api-btn compact ghost"
            :disabled="busy"
            @click="reset"
          >
            清空配置
          </button>
        </div>
      </header>
      <div
        class="api-endpoint"
        @input="clearFeedback"
        @change="clearFeedback"
      >
        <div class="api-field">
          <label for="api-tool-method">
            请求方法
          </label>
          <UiSelect
            id="api-tool-method"
            v-model="method"
            :options="methodOptions"
            label="请求方法"
            :disabled="busy"
            @change="clearFeedback"
          />
        </div>
        <label class="api-field api-address">
          <span>接口地址</span>
          <input
            id="api-tool-url"
            v-model="url"
            type="url"
            class="api-control mono"
            :maxlength="MAX_API_URL_LENGTH"
            placeholder="https://api.example.com/items"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :disabled="busy"
            :aria-invalid="errorField === 'url'"
            :aria-describedby="errorField === 'url' ? 'api-tool-error' : 'api-tool-url-hint'"
          />
        </label>
        <div class="api-field api-timeout">
          <label for="api-tool-timeout">
            超时
          </label>
          <UiSelect
            id="api-tool-timeout"
            v-model="timeoutMs"
            :options="timeoutOptions"
            label="超时"
            :disabled="busy"
            @change="clearFeedback"
          />
        </div>
      </div>
      <p
        id="api-tool-url-hint"
        class="api-hint"
      >
        支持 HTTP / HTTPS 完整地址。为避免将配置的请求转发到其他目标，请填写最终地址；不自动跟随重定向。
      </p>
      <div
        class="api-segmented"
        role="group"
        aria-label="请求详情"
      >
        <button
          type="button"
          :class="{ selected: requestTab === 'params' }"
          :aria-pressed="requestTab === 'params'"
          @click="chooseRequestTab('params')"
        >
          查询参数 <span
            v-if="paramCount"
            class="api-count"
          >
            {{ paramCount }}
          </span>
        </button>
        <button
          type="button"
          :class="{ selected: requestTab === 'headers' }"
          :aria-pressed="requestTab === 'headers'"
          @click="chooseRequestTab('headers')"
        >
          请求头 <span
            v-if="headerCount"
            class="api-count"
          >
            {{ headerCount }}
          </span>
        </button>
        <button
          type="button"
          :class="{ selected: requestTab === 'body' }"
          :aria-pressed="requestTab === 'body'"
          @click="chooseRequestTab('body')"
        >
          请求体
        </button>
      </div>
      <div
        v-if="requestTab !== 'body'"
        class="api-fields"
        :aria-label="rowLabel"
      >
        <p class="api-hint">
          {{ requestTab === 'params' ? '在现有 URL 查询参数之后按顺序追加，支持同名参数。' : '浏览器管理的请求头（如 Cookie、Host）不能手动设置；服务端须允许使用的跨域请求头。' }}
        </p>
        <div
          class="api-row-labels"
          aria-hidden="true"
        >
          <span>名称</span><span>值</span><span>操作</span>
        </div>
        <div
          v-for="(row,index) in currentRows"
          :key="row.id"
          class="api-pair-row"
          @input="clearFeedback"
        >
          <label class="api-field api-pair-field">
            <span class="api-mobile-label">
              名称
            </span><input
              :id="`api-row-key-${row.id}`"
              v-model="row.key"
              class="api-control mono"
              type="text"
              :placeholder="requestTab === 'params' ? '例如 page' : '例如 Accept'"
              :maxlength="MAX_API_KEY_LENGTH"
              :aria-label="`${rowLabel} ${index + 1} 名称`"
              :aria-invalid="errorField === requestTab && (errorRow === null || errorRow === index)"
              :aria-describedby="errorField === requestTab && (errorRow === null || errorRow === index) ? 'api-tool-error' : undefined"
              :disabled="busy"
              autocomplete="off"
              spellcheck="false"
            />
          </label>
          <label class="api-field api-pair-field">
            <span class="api-mobile-label">
              值
            </span><input
              v-model="row.value"
              class="api-control mono"
              type="text"
              :placeholder="requestTab === 'params' ? '例如 1' : '例如 application/json'"
              :maxlength="MAX_API_VALUE_LENGTH"
              :aria-label="`${rowLabel} ${index + 1} 值`"
              :aria-invalid="errorField === requestTab && (errorRow === null || errorRow === index)"
              :aria-describedby="errorField === requestTab && (errorRow === null || errorRow === index) ? 'api-tool-error' : undefined"
              :disabled="busy"
              autocomplete="off"
              spellcheck="false"
            />
          </label>
          <button
            type="button"
            class="api-btn api-remove"
            :aria-label="`删除第 ${index + 1} 项${rowLabel}`"
            :disabled="busy"
            @click="removeRow(row.id)"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <p
          v-if="currentRows.length === 0"
          class="api-empty-mini"
        >
          暂无{{ rowLabel }}，可按需添加。
        </p>
        <button
          id="api-add-row"
          type="button"
          class="api-btn api-add"
          :disabled="busy || currentRows.length >= MAX_API_ROWS"
          @click="addRow"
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
          </svg>添加{{ rowLabel }}
        </button>
      </div>
      <div
        v-else
        class="api-body-config"
        @input="clearFeedback"
        @change="clearFeedback"
      >
        <p
          v-if="!allowsBody"
          class="api-hint"
        >
          GET 和 HEAD 请求不发送请求体。已编辑的内容暂留在当前页面，切换其他方法后可继续编辑。
        </p>
        <template v-else>
          <div class="api-field api-format">
            <label for="api-tool-body-format">
              请求体类型
            </label>
            <UiSelect
              id="api-tool-body-format"
              v-model="bodyFormat"
              :options="bodyFormatOptions"
              label="请求体类型"
              :disabled="busy"
              @change="clearFeedback"
            />
          </div>
          <div
            v-if="bodyFormat !== 'none'"
            class="api-field"
          >
            <div class="api-section-heading">
              <label for="api-tool-body">
                请求体内容
              </label><span
                class="api-hint"
                :class="{ 'api-error-text': bodyBytes > MAX_API_BODY_BYTES }"
              >
                {{ bodyBytes.toLocaleString('zh-CN') }} / {{ MAX_API_BODY_BYTES.toLocaleString('zh-CN') }} B
              </span>
            </div>
            <textarea
              id="api-tool-body"
              v-model="body"
              class="api-control api-editor mono"
              :placeholder="bodyFormat === 'json' ? '{ &quot;name&quot;: &quot;example&quot; }' : '输入请求内容'"
              :maxlength="MAX_API_BODY_BYTES"
              :disabled="busy"
              :aria-invalid="errorField === 'body' || bodyBytes > MAX_API_BODY_BYTES"
              :aria-describedby="errorField === 'body' ? 'api-tool-error' : undefined"
              autocomplete="off"
              spellcheck="false"
            ></textarea>
            <p class="api-hint">
              JSON 会在发送前校验。未手动设置 Content-Type 时自动按请求体类型填写。
            </p>
          </div>
        </template>
      </div>
      <p
        v-if="requestError && errorField !== 'network'"
        id="api-tool-error"
        class="api-notice error"
        role="alert"
      >
        {{ requestError }}
      </p>
      <div class="api-send-actions">
        <button
          type="button"
          class="api-btn primary"
          :disabled="busy"
          @click="send"
        >
          <svg
            v-if="busy"
            class="api-spinner"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
              opacity=".3"
            /><path
              d="M12 3a9 9 0 0 1 9 9"
              stroke-linecap="round"
            />
          </svg>{{ busy ? '请求中…' : '发送请求' }}
        </button>
        <button
          type="button"
          class="api-btn"
          :disabled="!busy"
          @click="cancel"
        >
          取消请求
        </button>
        <span class="api-hint api-send-hint">
          配置只保留在当前页面内存，刷新即清空。
        </span>
      </div>
      <p
        v-if="message"
        class="api-notice"
        role="status"
      >
        {{ message }}
      </p>
    </section>

    <section
      class="api-card api-response"
      aria-labelledby="api-response-heading"
      :aria-busy="busy"
    >
      <header class="api-section-heading">
        <h3 id="api-response-heading">
          响应结果
        </h3><span
          v-if="response"
          class="api-status-label"
          :class="{ ok: response.ok, failed: !response.ok }"
        >
          {{ response.ok ? '请求成功' : '已收到非 2xx 响应' }}
        </span>
      </header>
      <p
        v-if="busy"
        class="api-empty"
        role="status"
      >
        正在等待接口响应…
      </p>
      <p
        v-else-if="requestError && errorField === 'network'"
        class="api-notice error"
        role="alert"
      >
        {{ requestError }}<br />浏览器的安全策略可能限制访问。可先使用本站示例检查连接，再根据目标接口文档检查 CORS 设置。
      </p>
      <template v-else-if="response">
        <dl
          class="api-metrics"
          aria-label="响应概览"
        >
          <div>
            <dt>HTTP 状态</dt><dd :class="{ 'api-error-text': !response.ok }">
              {{ statusDescription }}
            </dd>
          </div>
          <div><dt>耗时</dt><dd>{{ response.durationMs.toLocaleString('zh-CN') }} ms</dd></div>
          <div><dt>正文大小</dt><dd>{{ responseSize }}</dd></div>
          <div><dt>请求方法</dt><dd>{{ submittedMethod }}</dd></div>
        </dl>
        <div class="api-response-toolbar">
          <div
            class="api-segmented"
            role="group"
            aria-label="响应详情"
          >
            <button
              type="button"
              :class="{ selected: responseTab === 'body' }"
              :aria-pressed="responseTab === 'body'"
              @click="responseTab = 'body'"
            >
              响应正文
            </button><button
              type="button"
              :class="{ selected: responseTab === 'headers' }"
              :aria-pressed="responseTab === 'headers'"
              @click="responseTab = 'headers'"
            >
              响应头 <span class="api-count">
                {{ response.headers.length }}
              </span>
            </button>
          </div>
          <button
            v-if="responseTab === 'headers'"
            type="button"
            class="api-btn compact"
            :disabled="response.headers.length === 0"
            @click="copyHeaders"
          >
            复制响应头
          </button>
          <button
            v-else
            type="button"
            class="api-btn compact"
            :disabled="!visibleBody"
            @click="copyBody"
          >
            复制正文
          </button>
        </div>
        <template v-if="responseTab === 'body'">
          <div
            v-if="prettyResponse.formatted"
            class="api-actions"
            role="group"
            aria-label="响应正文格式"
          >
            <button
              type="button"
              class="api-btn compact"
              :class="{ 'api-selected': responseMode === 'pretty' }"
              :aria-pressed="responseMode === 'pretty'"
              @click="responseMode = 'pretty'"
            >
              格式化 JSON
            </button><button
              type="button"
              class="api-btn compact"
              :class="{ 'api-selected': responseMode === 'raw' }"
              :aria-pressed="responseMode === 'raw'"
              @click="responseMode = 'raw'"
            >
              原始文本
            </button>
          </div>
          <p
            v-if="responseNotice"
            class="api-notice"
            role="status"
          >
            {{ responseNotice }}
          </p>
          <textarea
            v-if="!response.binary && visibleBody"
            id="api-tool-response"
            class="api-control api-editor api-output mono"
            :value="visibleBody"
            readonly
            spellcheck="false"
            aria-label="接口响应正文"
          ></textarea>
          <p
            v-else-if="!response.binary"
            class="api-empty-mini"
          >
            此响应没有正文。
          </p>
          <p
            v-if="response.contentType"
            class="api-hint api-content-type"
          >
            Content-Type：{{ response.contentType }}
          </p>
        </template>
        <template v-else>
          <p class="api-hint">
            仅展示浏览器允许读取的响应头。跨域接口可通过 Access-Control-Expose-Headers 暴露其他响应头。
          </p>
          <div
            v-if="response.headers.length > 0"
            class="api-headers-table"
          >
            <div
              v-for="([key,value],index) in response.headers"
              :key="index"
              class="api-header-row"
            >
              <code>{{ key }}</code><span>{{ value }}</span>
            </div>
          </div>
          <p
            v-else
            class="api-empty-mini"
          >
            此响应没有可读取的响应头。
          </p>
          <p
            v-if="response.headersTruncated"
            class="api-notice"
          >
            响应头超过预览上限，已截断展示。
          </p>
        </template>
      </template>
      <p
        v-else
        class="api-empty"
      >
        尚未发送请求。配置接口后点击“发送请求”，在这里查看 HTTP 状态、耗时、响应头和正文；也可使用本站示例。
      </p>
    </section>
  </div>
</template>

<style scoped>
.api-workspace {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 16px;
  color: var(--vp-c-text-1);
}

.api-disclosure {
  display: flex;
  align-items: flex-start;
  padding: 12px 14px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--tool-muted);
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-text-2);
  gap: 10px;
}

.api-disclosure svg {
  flex: none;
  margin-top: 2px;
  color: var(--vp-c-brand-1);
}

.api-disclosure strong {
  display: block;
  font-size: 14px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.api-disclosure p {
  margin-top: 4px;
}

.api-card {
  display: grid;
  padding: 18px;
  border: 1px solid var(--tool-border);
  border-radius: 12px;
  background: var(--tool-surface);
  min-width: 0;
  gap: 14px;
}

.api-section-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
  min-height: var(--ms-form-compact-height, 32px);
  gap: 8px;
}

.api-section-heading h3 {
  margin: 0;
  line-height: 1.45;
  font-size: 15px;
  font-weight: 650;
}

.api-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
  gap: 8px;
}

.api-endpoint {
  display: grid;
  grid-template-columns: 126px minmax(0, 1fr) 116px;
  gap: 12px;
  align-items: start;
  min-width: 0;
}

.api-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.api-field > span,
.api-field > label,
.api-section-heading > label {
  display: block;
  line-height: var(--ms-form-line-height, 20px);
  font-size: 14px;
  font-weight: 600;
}

.api-control {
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

.api-control {
  padding: 8px var(--ms-form-padding, 12px);
}

.api-control.mono,
.api-header-row code {
  font-family: var(--vp-font-family-mono);
}

.api-control::placeholder {
  opacity: 0.8;
  color: var(--vp-c-text-2);
}

.api-control:disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.api-control[aria-invalid="true"] {
  border-color: var(--vp-c-danger-1);
}

.api-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px var(--ms-form-padding, 12px);
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  box-sizing: border-box;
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

.api-btn:hover:not(:disabled) {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.api-btn.primary {
  border-color: transparent;
  background: var(--vp-button-brand-bg);
  min-width: 112px;
  color: var(--vp-button-brand-text);
}

.api-btn.primary:hover:not(:disabled) {
  border-color: transparent;
  background: var(--vp-button-brand-hover-bg);
  color: var(--vp-button-brand-hover-text);
}

.api-btn.compact {
  padding: 5px var(--ms-form-padding, 12px);
  min-height: var(--ms-form-compact-height, 32px);
}

.api-btn.ghost {
  border-color: transparent;
  background: transparent;
  color: var(--vp-c-text-2);
}

.api-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.api-btn:focus-visible,
.api-control:focus-visible,
.api-segmented button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.api-btn.api-selected {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.api-segmented {
  display: inline-flex;
  flex-wrap: wrap;
  padding: 4px;
  border: 1px solid var(--tool-border);
  border-radius: 10px;
  background: var(--tool-muted);
  max-width: 100%;
  justify-self: start;
  gap: 4px;
}

.api-segmented button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px 12px;
  border: 1px solid transparent;
  border-radius: 6px;
  min-height: var(--ms-form-height, 44px);
  line-height: var(--ms-form-line-height, 20px);
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--vp-c-text-2);
  gap: 6px;
}

.api-segmented button:hover {
  color: var(--vp-c-brand-1);
}

.api-segmented button.selected {
  border-color: var(--tool-border);
  background: var(--tool-surface);
  color: var(--vp-c-brand-1);
}

.api-count {
  font-size: 12px;
  font-weight: 600;
  color: inherit;
  font-variant-numeric: tabular-nums;
}

.api-fields,
.api-body-config {
  display: grid;
  min-width: 0;
  gap: 10px;
}

.api-row-labels,
.api-pair-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr) 44px;
  align-items: end;
  min-width: 0;
  gap: 8px;
}

.api-row-labels {
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.api-row-labels span:last-child {
  text-align: center;
}

.api-pair-field .api-mobile-label {
  display: none;
}

.api-btn.api-remove {
  padding: 0;
  width: var(--ms-form-height, 44px);
  justify-self: end;
}

.api-btn.api-add {
  justify-self: start;
}

.api-format {
  max-width: 320px;
}

.api-control.api-editor {
  display: block;
  padding: 12px;
  min-height: 180px;
  line-height: 1.7;
  overflow: auto;
  resize: vertical;
}

.api-control.api-output {
  background-color: var(--tool-muted);
  height: clamp(230px, 38vh, 440px);
  min-height: 230px;
}

.api-send-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.api-send-hint {
  margin-inline-start: auto;
}

.api-hint {
  line-height: 1.65;
  font-size: 12px;
  color: var(--vp-c-text-2);
  overflow-wrap: anywhere;
}

.api-notice {
  padding: 10px 12px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--vp-c-brand-soft);
  line-height: 1.65;
  font-size: 13px;
  color: var(--vp-c-text-1);
  overflow-wrap: anywhere;
}

.api-notice.error {
  border-color: var(--vp-c-danger-1);
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
}

.api-error-text {
  color: var(--vp-c-danger-1);
}

.api-status-label {
  display: inline-flex;
  align-items: center;
  padding: 5px 10px;
  border: 1px solid var(--tool-border);
  border-radius: 99px;
  min-height: var(--ms-form-compact-height, 32px);
  line-height: var(--ms-form-line-height, 20px);
  font-size: 12px;
  font-weight: 600;
}

.api-status-label.ok {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.api-status-label.failed {
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
}

.api-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}

.api-metrics > div {
  display: flex;
  flex-direction: column;
  padding: 12px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--tool-muted);
  min-width: 0;
  gap: 5px;
}

.api-metrics dt {
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.api-metrics dd {
  margin: 0;
  line-height: 1.5;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  font-weight: 650;
  overflow-wrap: anywhere;
}

.api-response-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.api-empty {
  display: grid;
  padding: 20px;
  border: 1px dashed var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--tool-muted);
  min-height: 124px;
  line-height: 1.7;
  font-size: 14px;
  text-align: center;
  color: var(--vp-c-text-2);
  place-items: center;
}

.api-empty-mini {
  padding: 12px;
  border: 1px dashed var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.api-headers-table {
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius, 8px);
  min-width: 0;
  overflow: hidden;
}

.api-header-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.8fr);
  padding: 10px 12px;
  line-height: 1.6;
  font-size: 13px;
  gap: 12px;
  overflow-wrap: anywhere;
}

.api-header-row + .api-header-row {
  border-top: 1px solid var(--tool-border);
}

.api-header-row code {
  color: var(--vp-c-text-2);
}

.api-spinner {
  animation: api-spin 0.9s linear infinite;
}

@keyframes api-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 760px) {
  .api-endpoint {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }

  .api-address {
    grid-area: 2 / 1 / 3 / -1;
  }

  .api-timeout {
    grid-column: 2;
    grid-row: 1;
  }

  .api-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .api-card {
    padding: 12px;
    gap: 12px;
  }

  .api-segmented {
    justify-self: stretch;
  }

  .api-segmented button {
    flex: 1 1 auto;
    padding-inline: 8px;
  }

  .api-btn.compact {
    min-height: var(--ms-form-height, 44px);
  }

  .api-control {
    font-size: 16px;
  }

  .api-row-labels {
    display: none;
  }

  .api-pair-row {
    grid-template-columns: minmax(0, 1fr) 44px;
    gap: 8px;
    padding: 10px;
    border: 1px solid var(--tool-border);
    border-radius: var(--ms-form-radius, 8px);
  }

  .api-pair-field {
    grid-column: 1;
    gap: 4px;
  }

  .api-pair-field .api-mobile-label {
    display: block;
    font-size: 12px;
    color: var(--vp-c-text-2);
  }

  .api-btn.api-remove {
    grid-column: 2;
    grid-row: 1 / 3;
    align-self: end;
  }

  .api-response-toolbar > .api-segmented {
    flex: 1 1 100%;
  }

  .api-send-hint {
    flex-basis: 100%;
    margin-inline-start: 0;
  }

  .api-header-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
  }
}

@media (max-width: 400px) {
  .api-endpoint {
    grid-template-columns: minmax(0, 1fr);
  }

  .api-address,
  .api-timeout {
    grid-area: auto;
  }
}

@media (prefers-reduced-motion: reduce) {
  .api-spinner {
    animation: none;
  }

  .api-btn {
    transition: none;
  }
}
</style>
