/**
 * 单次浏览器 HTTP 请求模型。
 * 输入校验、请求配置与有限响应读取独立于界面，便于测试；不代理、不持久化、不自动请求或重试。
 */
import type {
  IQueryParam
} from "../../utils/url-query.ts";
import {
  hasAsciiControl
} from "../../utils/url-query.ts";

const API_METHODS = Object.freeze([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS"
] as const);

const MAX_API_URL_LENGTH = 8192;

const MAX_API_ROWS = 50;

const MAX_API_KEY_LENGTH = 512;

const MAX_API_VALUE_LENGTH = 4096;

const MAX_API_BODY_BYTES = 256 * 1024;

const MAX_API_RESPONSE_BYTES = 512 * 1024;

const API_TIMEOUT_OPTIONS = Object.freeze([
  10_000,
  30_000,
  60_000
]);

type TApiMethod = typeof API_METHODS[number];
type TApiBodyFormat = "none" | "json" | "text";
type TApiField = "url" | "params" | "headers" | "body";

/** 请求配置中的错误保留字段与行号，便于编辑器定位。 */
interface IApiInputError extends Error {
  field: TApiField;
  rowIndex?: number;
}

/** 输入项允许为空，具体限制由请求构建时统一校验。 */
interface IApiInput {
  url?: string;
  method?: TApiMethod;
  params?: IQueryParam[];
  headers?: IQueryParam[];
  bodyFormat?: TApiBodyFormat;
  body?: string;
}

/** 校验和编码完成后可直接交给 fetch 的请求。 */
interface IApiRequest {
  url: string;
  method: TApiMethod;
  headers: Headers;
  body: string | undefined;
}

/** 允许传入取消信号和独立的网络实现，时间单位为毫秒，大小单位为字节。 */
interface IApiRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  responseLimit?: number;
}

interface IApiResponseBody {
  body: string;
  byteLength: number;
  truncated: boolean;
  binary: boolean;
}

/** 响应头与正文均受预览大小限制。 */
interface IApiResponse extends IApiResponseBody {
  status: number;
  statusText: string;
  ok: boolean;
  durationMs: number;
  headers: [string, string][];
  headersTruncated: boolean;
  contentType: string;
  contentLength: string;
}

const encoder = new TextEncoder();

// Fetch 会拒绝或自动管理这些请求头；明确提示，不静默删除用户输入。
const browserManagedHeaders = new Set([
  "accept-charset",
  "accept-encoding",
  "access-control-request-headers",
  "access-control-request-method",
  "connection",
  "content-length",
  "cookie",
  "cookie2",
  "date",
  "dnt",
  "expect",
  "host",
  "keep-alive",
  "origin",
  "referer",
  "set-cookie",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "user-agent",
  "via",
  "x-http-method",
  "x-http-method-override",
  "x-method-override"
]);

/**
 * 判断浏览器能否为当前方法发送请求体。
 * @param method 选中的 HTTP 方法。
 * @returns 已支持且允许发送正文时返回 true。
 */
function apiMethodAllowsBody(method: TApiMethod): boolean {
  return API_METHODS.includes(method) && method !== "GET" && method !== "HEAD";
}

/**
 * 抛出可供界面定位的请求配置错误。
 * @param field 出错的输入区域。
 * @param message 用户可读的错误原因。
 * @param rowIndex 可选的原始行号，从零开始。
 * @returns {never} 始终抛出错误。
 */
function fail(field: TApiField, message: string, rowIndex?: number): never {
  const error: IApiInputError = Object.assign(new Error(message), {
    field
  });

  if (rowIndex !== undefined) {
    error.rowIndex = rowIndex;
  }

  throw error;
}

/**
 * 判断是否为混合内容检查中允许的本机地址。
 * @param hostname 已由 URL 规范化的主机名。
 * @returns 主机名指向本机时返回 true。
 */
function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "[::1]" || (/^127(?:\.\d{1,3}){3}$/).test(hostname);
}

/**
 * 检查键值对并保留非空项的原始行号。
 * @param rows 输入表格的全部行。
 * @param field 所属的请求配置区域。
 * @param label 错误提示中显示的字段名称。
 * @returns 有效的非空键值对及行号。
 */
function checkRows(rows: IQueryParam[], field: "params" | "headers", label: string): (IQueryParam & { index: number })[] {
  if (!Array.isArray(rows) || rows.length > MAX_API_ROWS) {
    fail(field, `${label}最多支持 ${MAX_API_ROWS} 项。`);
  }

  return rows.flatMap((row, index) => {
    if (!row || typeof row.key !== "string" || typeof row.value !== "string") {
      fail(field, `第 ${index + 1} 项${label}格式无效。`, index);
    }

    if (row.key.length > MAX_API_KEY_LENGTH || row.value.length > MAX_API_VALUE_LENGTH) {
      fail(field, `第 ${index + 1} 项${label}太长。`, index);
    }

    if (row.key === "" && row.value === "") {
      return [];
    }

    if (!row.key.trim()) {
      fail(field, `请填写第 ${index + 1} 项${label}名称。`, index);
    }

    return [
      {
        key: row.key,
        value: row.value,
        index
      }
    ];
  });
}

/**
 * 校验请求配置，保留 URL 原有编码并按顺序追加查询项。
 * @param input 请求地址、方法、查询参数、请求头与正文。
 * @param context 当前页面信息。
 * @param context.pageProtocol 当前页面协议，用于检查混合内容。
 * @returns 可直接发送的单次请求。
 */
function buildApiRequest(input: IApiInput = {}, context: { pageProtocol?: string } = {}): IApiRequest {
  const {
    url = "", method = "GET", params = [], headers = [], bodyFormat = "none", body = ""
  } = input;

  const {
    pageProtocol = ""
  } = context;

  if (!API_METHODS.includes(method)) {
    fail("url", "请选择支持的 HTTP 请求方法。");
  }

  if (typeof url !== "string" || !url.trim() || url.length > MAX_API_URL_LENGTH || hasAsciiControl(url)) {
    fail("url", "请输入有效的完整 HTTP / HTTPS 接口地址。");
  }

  let address: URL;

  try {
    if (!(/^https?:\/\//i).test(url.trim())) {
      throw new Error("地址格式无效。");
    }

    address = new URL(url.trim());

    if (!address.hostname || ![
      "http:",
      "https:"
    ].includes(address.protocol)) {
      throw new Error("地址格式无效。");
    }
  } catch {
    fail("url", "请输入有效的完整 HTTP / HTTPS 接口地址。");
  }

  if (address.username || address.password) {
    fail("url", "接口地址不能包含用户名或密码；认证请按接口文档配置请求头。");
  }

  // HTTPS 页面不能访问普通不安全 HTTP 服务；可信的本机开发地址保留，由浏览器执行自己的策略。
  if (pageProtocol === "https:" && address.protocol === "http:" && !isLoopback(address.hostname)) {
    fail("url", "HTTPS 页面无法直接请求非本机 HTTP 接口（混合内容），请使用目标接口的 HTTPS 地址。");
  }

  address.hash = "";
  const extra = new URLSearchParams();

  for (const {
    key, value, index
  } of checkRows(params, "params", "查询参数")) {
    try {
      encodeURIComponent(key);
      encodeURIComponent(value);
    } catch {
      fail("params", `第 ${index + 1} 项查询参数包含无效字符。`, index);
    }

    extra.append(key, value);
  }

  // 直接追加编码后的参数，避免 URLSearchParams 修改原 URL 中 %20、+ 等原始编码。
  const suffix = extra.toString();

  if (suffix) {
    address.search = address.search ? `${address.search}&${suffix}` : `?${suffix}`;
  }

  if (address.href.length > MAX_API_URL_LENGTH) {
    fail("params", `生成的接口地址不能超过 ${MAX_API_URL_LENGTH} 个字符。`);
  }

  const requestHeaders = new Headers();

  for (const {
    key, value, index
  } of checkRows(headers, "headers", "请求头")) {
    const name = key.trim().toLowerCase();

    if (browserManagedHeaders.has(name) || name.startsWith("sec-") || name.startsWith("proxy-")) {
      fail("headers", `第 ${index + 1} 项请求头由浏览器管理，无法手动设置。`, index);
    }

    try {
      if (hasAsciiControl(key) || hasAsciiControl(value)) {
        throw new Error("请求头包含控制字符。");
      }

      requestHeaders.append(name, value);
    } catch {
      fail("headers", `第 ${index + 1} 项请求头无效，请检查名称和值。`, index);
    }
  }

  if (![
    "none",
    "json",
    "text"
  ].includes(bodyFormat)) {
    fail("body", "请选择有效的请求体格式。");
  }

  let requestBody: string | undefined;

  if (apiMethodAllowsBody(method) && bodyFormat !== "none") {
    if (typeof body !== "string" || encoder.encode(body).byteLength > MAX_API_BODY_BYTES) {
      fail("body", "请求体不能超过 256 KiB。");
    }

    if (bodyFormat === "json") {
      try {
        JSON.parse(body);
      } catch {
        fail("body", "请求体不是有效的 JSON，请检查格式。");
      }
    }

    requestBody = body;

    if (!requestHeaders.has("content-type")) {
      requestHeaders.set("content-type", bodyFormat === "json" ? "application/json;charset=UTF-8" : "text/plain;charset=UTF-8");
    }
  }

  return {
    url: address.href,
    method,
    headers: requestHeaders,
    body: requestBody
  };
}

/**
 * 判断响应是否可作为纯文本预览。
 * @param contentType 响应的 Content-Type。
 * @returns 可读取文本或未声明类型时返回 true。
 */
function isTextContentType(contentType: string): boolean {
  const mime = contentType.split(";", 1)[0].trim().toLowerCase();

  return !mime || mime.startsWith("text/") || (/(?:^|\/|\+)(?:json|xml)$/).test(mime)
    || [
      "application/javascript",
      "application/x-javascript",
      "application/x-www-form-urlencoded",
      "application/graphql"
    ].includes(mime);
}

/**
 * 根据字符集创建解码器，遇到未知编码时回退至 UTF-8。
 * @param contentType 响应的 Content-Type。
 * @returns 可逐块解码响应的文本解码器。
 */
function decoderFor(contentType: string): TextDecoder {
  const charset = contentType.match(/(?:^|;)\s*charset\s*=\s*["']?([^;"'\s]+)/i)?.[1] || "utf8";

  try {
    return new TextDecoder(charset);
  } catch {
    return new TextDecoder();
  }
}

/**
 * 取消未读取完的正文，忽略流已关闭产生的拒绝。
 * @param body 可取消的正文流或其读取器。
 * @returns {void} 无返回值
 */
function releaseBody(body: Response["body"] | ReadableStreamDefaultReader<Uint8Array>): void {
  if (body) {
    void body.cancel().catch(() => {
      return undefined;
    });
  }
}

/**
 * 只读取有限大小的文本正文，二进制响应不进入预览。
 * @param response 已收到响应头的网络响应。
 * @param contentType 响应的 Content-Type。
 * @param limit 预览字节上限。
 * @param signal 与请求共用的取消信号。
 * @returns 正文预览、已读字节数以及截断和二进制标志。
 */
async function readBody(response: Response, contentType: string, limit: number, signal: AbortSignal): Promise<IApiResponseBody> {
  if (!response.body) {
    return {
      body: "",
      byteLength: 0,
      truncated: false,
      binary: false
    };
  }

  if (!isTextContentType(contentType)) {
    releaseBody(response.body);

    return {
      body: "",
      byteLength: 0,
      truncated: false,
      binary: true
    };
  }

  const reader = response.body.getReader();

  const decoder = decoderFor(contentType);

  const chunks: string[] = [];

  let byteLength = 0;

  let truncated = false;

  let complete = false;

  /**
   * 取消读取器，尽早解除阻塞中的读取操作。
   * @returns {void} 无返回值
   */
  const abortRead = (): void => {
    return releaseBody(reader);
  };

  signal.addEventListener("abort", abortRead, {
    once: true
  });

  try {
    while (true) {
      if (signal.aborted) {
        throw new Error("请求已取消。");
      }

      const {
        value, done
      // eslint-disable-next-line no-await-in-loop -- 响应流按顺序解码，到达预览上限后不再请求下一块。
      } = await reader.read();

      if (done) {
        complete = true;

        break;
      }

      const remaining = limit - byteLength;

      const part = value.subarray(0, remaining);

      byteLength += part.byteLength;
      chunks.push(decoder.decode(part, {
        stream: true
      }));

      if (part.byteLength < value.byteLength) {
        truncated = true;

        break;
      }
    }

    chunks.push(decoder.decode());

    return {
      body: chunks.join(""),
      byteLength,
      truncated,
      binary: false
    };
  } finally {
    signal.removeEventListener("abort", abortRead);

    if (!complete) {
      releaseBody(reader);
    }

    reader.releaseLock();
  }
}

/**
 * 发送一次请求，响应头和正文读取共用超时与取消信号。
 * @param request 经校验的请求配置。
 * @param options 取消信号、超时时间、网络实现和预览大小限制。
 * @returns 响应状态、耗时、可见响应头及受限的正文预览。
 */
async function sendApiRequest(request: IApiRequest, options: IApiRequestOptions = {}): Promise<IApiResponse> {
  const {
    signal, timeoutMs = 30_000, fetchImpl = fetch, responseLimit = MAX_API_RESPONSE_BYTES
  } = options;

  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60_000) {
    throw new Error("超时时间无效，请选择 60 秒以内。");
  }

  if (!Number.isSafeInteger(responseLimit) || responseLimit <= 0 || responseLimit > MAX_API_RESPONSE_BYTES) {
    throw new Error("响应预览大小无效。");
  }

  const controller = new AbortController();

  let timedOut = false;

  /**
   * 将用户的取消信号转给当前请求。
   * @returns {void} 无返回值
   */
  const abort = (): void => {
    return controller.abort();
  };

  if (signal?.aborted) {
    abort();
  } else {
    signal?.addEventListener("abort", abort, {
      once: true
    });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const started = performance.now();

  try {
    if (controller.signal.aborted) {
      throw new Error("请求已取消。");
    }

    const response = await fetchImpl(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: controller.signal,
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",

      // 不自动重定向，避免把用户配置的请求发送到另一个目标地址。
      redirect: "error"
    });

    if (controller.signal.aborted) {
      releaseBody(response.body);

      throw new Error("请求已取消。");
    }

    const contentType = response.headers.get("content-type") || "";

    const contentLength = response.headers.get("content-length") || "";

    const body = await readBody(response, contentType, responseLimit, controller.signal);

    if (controller.signal.aborted) {
      throw new Error("请求已取消。");
    }

    // 浏览器只暴露允许读取的响应头；额外限制预览大小。
    const headers: IApiResponse["headers"] = [];

    let headerLength = 0;

    let headersTruncated = false;

    for (const [
      key,
      value
    ] of response.headers.entries()) {
      if (headers.length >= 100 || headerLength + key.length + value.length > 64 * 1024) {
        headersTruncated = true;

        break;
      }

      headers.push([
        key,
        value
      ]);
      headerLength += key.length + value.length;
    }

    return {
      status: response.status,
      statusText: response.statusText,
      ok: response.ok,
      durationMs: Math.round(performance.now() - started),
      headers,
      headersTruncated,
      contentType,
      contentLength,
      ...body
    };
  } catch (error) {
    if (timedOut) {
      throw new Error("请求超时，请确认接口可用，或调整超时时间。", {
        cause: error
      });
    }

    if (signal?.aborted || controller.signal.aborted) {
      throw new Error("请求已取消。", {
        cause: error
      });
    }

    // 浏览器不会向脚本暴露跨域请求失败的详细原因，不能将所有失败称为 CORS。
    if (error instanceof TypeError) {
      throw new Error("浏览器无法读取接口响应。请检查网络、请求地址、目标服务的 CORS 配置及是否发生重定向。", {
        cause: error
      });
    }

    throw new Error("读取接口响应失败，请检查网络或服务状态后重试。", {
      cause: error
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/**
 * 格式化只改变 JSON 空白，不改写数值、重复键、转义字符或键顺序。
 * 先校验 JSON 再按字符排版；格式化输出也有大小上限，避免深层对象造成过大缩进。
 * @param response 需要排版的正文以及截断和二进制标志。
 * @returns 排版后的文本和是否应用格式化的标志。
 */
function formatApiResponse(response?: Partial<IApiResponseBody> | null): {
  text: string;
  formatted: boolean;
} {
  const raw = response?.body ?? "";

  if (!raw || response?.truncated || response?.binary) {
    return {
      text: raw,
      formatted: false
    };
  }

  try {
    JSON.parse(raw);
  } catch {
    return {
      text: raw,
      formatted: false
    };
  }

  let depth = 0;

  let inString = false;

  let escaped = false;

  let result = "";

  /**
   * 在长度限制内追加一段文本。
   * @param text 待追加的 JSON 内容。
   * @returns {void} 无返回值
   */
  const append = (text: string): void => {
    result += text;

    if (result.length > MAX_API_RESPONSE_BYTES * 2) {
      throw new Error("格式化结果超过预览限制。");
    }
  };

  /**
   * 定位下一个非空白字符，让空对象、空数组保持紧凑。
   * @param start 搜索的起始索引。
   * @returns 下一个有效索引或文本长度。
   */
  const nextNonSpace = (start: number): number => {
    let index = start;

    while (index < raw.length && (/\s/).test(raw[index])) {
      index++;
    }

    return index;
  };

  /**
   * 排版一项 JSON 语法，保留原有转义序列、数值和键顺序。
   * @param index 当前字符的偏移量。
   * @returns 已处理的最后一个字符的位置，空数组与空对象会跳过中间空白。
   */
  const appendToken = (index: number): number => {
    const char = raw[index];

    if (inString) {
      append(char);

      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }

      return index;
    }

    switch (char) {
      case "\"": {
        inString = true;
        append(char);

        break;
      }
      case "{":
      case "[": {
        const next = nextNonSpace(index + 1);

        if ((char === "{" && raw[next] === "}") || (char === "[" && raw[next] === "]")) {
          append(char + raw[next]);

          return next;
        }

        depth++;

        if (depth > 100) {
          throw new Error("JSON 层级超过预览限制。");
        }

        append(`${char}\n${"  ".repeat(depth)}`);

        break;
      }
      case "}":
      case "]": {
        depth--;
        append(`\n${"  ".repeat(depth)}${char}`);

        break;
      }
      case ",": {
        append(`,\n${"  ".repeat(depth)}`);

        break;
      }
      case ":": {
        append(": ");

        break;
      }
      default: {
        if (!(/\s/).test(char)) {
          append(char);
        }
      }
    }

    return index;
  };

  try {
    for (let index = 0; index < raw.length; index++) {
      index = appendToken(index);
    }
  } catch {
    return {
      text: raw,
      formatted: false
    };
  }

  return {
    text: result,
    formatted: true
  };
}

export type {
  TApiMethod, TApiBodyFormat, TApiField, IApiInputError, IApiInput, IApiRequest, IApiRequestOptions, IApiResponse
};
export {
  API_METHODS, MAX_API_URL_LENGTH, MAX_API_ROWS, MAX_API_KEY_LENGTH, MAX_API_VALUE_LENGTH, MAX_API_BODY_BYTES, MAX_API_RESPONSE_BYTES,
  API_TIMEOUT_OPTIONS, apiMethodAllowsBody, buildApiRequest, sendApiRequest, formatApiResponse
};
