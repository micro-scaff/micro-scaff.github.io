/**
 * 单次浏览器 HTTP 请求模型。
 * 输入校验、请求配置与有限响应读取独立于界面，便于测试；不代理、不持久化、不自动请求或重试。
 */
export const API_METHODS = Object.freeze(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
export const MAX_API_URL_LENGTH = 8192;
export const MAX_API_ROWS = 50;
export const MAX_API_KEY_LENGTH = 512;
export const MAX_API_VALUE_LENGTH = 4096;
export const MAX_API_BODY_BYTES = 256 * 1024;
export const MAX_API_RESPONSE_BYTES = 512 * 1024;
export const API_TIMEOUT_OPTIONS = Object.freeze([10_000, 30_000, 60_000]);

const encoder = new TextEncoder();
// Fetch 会拒绝或自动管理这些请求头；明确提示，不静默删除用户输入。
const browserManagedHeaders = new Set([
  'accept-charset', 'accept-encoding', 'access-control-request-headers', 'access-control-request-method',
  'connection', 'content-length', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive',
  'origin', 'referer', 'set-cookie', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'user-agent', 'via',
  'x-http-method', 'x-http-method-override', 'x-method-override',
]);
const hasControlCharacters = /[\u0000-\u001f\u007f]/;

export function apiMethodAllowsBody(method) {
  return API_METHODS.includes(method) && method !== 'GET' && method !== 'HEAD';
}

function fail(field, message, rowIndex) {
  const error = new Error(message);
  error.field = field;
  if (rowIndex !== undefined) error.rowIndex = rowIndex;
  throw error;
}

function isLoopback(hostname) {
  return hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

function checkRows(rows, field, label) {
  if (!Array.isArray(rows) || rows.length > MAX_API_ROWS) fail(field, `${label}最多支持 ${MAX_API_ROWS} 项。`);
  return rows.flatMap((row, index) => {
    if (!row || typeof row.key !== 'string' || typeof row.value !== 'string') fail(field, `第 ${index + 1} 项${label}格式无效。`, index);
    if (row.key.length > MAX_API_KEY_LENGTH || row.value.length > MAX_API_VALUE_LENGTH) fail(field, `第 ${index + 1} 项${label}太长。`, index);
    if (row.key === '' && row.value === '') return [];
    if (!row.key.trim()) fail(field, `请填写第 ${index + 1} 项${label}名称。`, index);
    return [{ key: row.key, value: row.value, index }];
  });
}

/** 保留 URL 原有查询字符串的编码；新增查询项按输入顺序追加，允许重复名称。 */
export function buildApiRequest({ url = '', method = 'GET', params = [], headers = [], bodyFormat = 'none', body = '' } = {}, { pageProtocol = '' } = {}) {
  if (!API_METHODS.includes(method)) fail('url', '请选择支持的 HTTP 请求方法。');
  if (typeof url !== 'string' || !url.trim() || url.length > MAX_API_URL_LENGTH || hasControlCharacters.test(url)) fail('url', '请输入有效的完整 HTTP / HTTPS 接口地址。');
  let address;
  try {
    if (!/^https?:\/\//i.test(url.trim())) throw new Error();
    address = new URL(url.trim());
    if (!address.hostname || !['http:', 'https:'].includes(address.protocol)) throw new Error();
  } catch {
    fail('url', '请输入有效的完整 HTTP / HTTPS 接口地址。');
  }
  if (address.username || address.password) fail('url', '接口地址不能包含用户名或密码；认证请按接口文档配置请求头。');
  // HTTPS 页面不能访问普通不安全 HTTP 服务；可信的本机开发地址保留，由浏览器执行自己的策略。
  if (pageProtocol === 'https:' && address.protocol === 'http:' && !isLoopback(address.hostname)) {
    fail('url', 'HTTPS 页面无法直接请求非本机 HTTP 接口（混合内容），请使用目标接口的 HTTPS 地址。');
  }
  address.hash = '';
  const extra = new URLSearchParams();
  for (const { key, value, index } of checkRows(params, 'params', '查询参数')) {
    try { encodeURIComponent(key); encodeURIComponent(value); }
    catch { fail('params', `第 ${index + 1} 项查询参数包含无效字符。`, index); }
    extra.append(key, value);
  }
  // 直接追加编码后的参数，避免 URLSearchParams 修改原 URL 中 %20、+ 等原始编码。
  const suffix = extra.toString();
  if (suffix) address.search = address.search ? `${address.search}&${suffix}` : `?${suffix}`;
  if (address.href.length > MAX_API_URL_LENGTH) fail('params', `生成的接口地址不能超过 ${MAX_API_URL_LENGTH} 个字符。`);

  const requestHeaders = new Headers();
  for (const { key, value, index } of checkRows(headers, 'headers', '请求头')) {
    const name = key.trim().toLowerCase();
    if (browserManagedHeaders.has(name) || name.startsWith('sec-') || name.startsWith('proxy-')) {
      fail('headers', `第 ${index + 1} 项请求头由浏览器管理，无法手动设置。`, index);
    }
    try {
      if (hasControlCharacters.test(key) || hasControlCharacters.test(value)) throw new Error();
      requestHeaders.append(name, value);
    } catch {
      fail('headers', `第 ${index + 1} 项请求头无效，请检查名称和值。`, index);
    }
  }

  if (!['none', 'json', 'text'].includes(bodyFormat)) fail('body', '请选择有效的请求体格式。');
  let requestBody;
  if (apiMethodAllowsBody(method) && bodyFormat !== 'none') {
    if (typeof body !== 'string' || encoder.encode(body).byteLength > MAX_API_BODY_BYTES) fail('body', '请求体不能超过 256 KiB。');
    if (bodyFormat === 'json') {
      try { JSON.parse(body); }
      catch { fail('body', '请求体不是有效的 JSON，请检查格式。'); }
    }
    requestBody = body;
    if (!requestHeaders.has('content-type')) {
      requestHeaders.set('content-type', bodyFormat === 'json' ? 'application/json;charset=UTF-8' : 'text/plain;charset=UTF-8');
    }
  }
  return { url: address.href, method, headers: requestHeaders, body: requestBody };
}

function isTextContentType(contentType) {
  const mime = contentType.split(';', 1)[0].trim().toLowerCase();
  return !mime || mime.startsWith('text/') || /(?:^|\/|\+)(?:json|xml)$/.test(mime)
    || ['application/javascript', 'application/x-javascript', 'application/x-www-form-urlencoded', 'application/graphql'].includes(mime);
}

function decoderFor(contentType) {
  const charset = contentType.match(/(?:^|;)\s*charset\s*=\s*["']?([^;"'\s]+)/i)?.[1] || 'utf-8';
  try { return new TextDecoder(charset); }
  catch { return new TextDecoder(); }
}

function releaseBody(body) {
  if (body) void body.cancel().catch(() => {});
}

/** 只读取有限大小的正文。二进制数据不下载到预览，不执行 HTML 或脚本。 */
async function readBody(response, contentType, limit, signal) {
  if (!response.body) return { body: '', byteLength: 0, truncated: false, binary: false };
  if (!isTextContentType(contentType)) {
    releaseBody(response.body);
    return { body: '', byteLength: 0, truncated: false, binary: true };
  }
  const reader = response.body.getReader();
  const decoder = decoderFor(contentType);
  const chunks = [];
  let byteLength = 0;
  let truncated = false;
  let complete = false;
  // 原生 fetch 会自行中止正文流；显式取消读取也能尽早结束正在等待的 read()。
  const abortRead = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', abortRead, { once: true });
  try {
    while (true) {
      if (signal.aborted) throw new Error('请求已取消。');
      const { value, done } = await reader.read();
      if (done) { complete = true; break; }
      const remaining = limit - byteLength;
      const part = value.subarray(0, remaining);
      byteLength += part.byteLength;
      chunks.push(decoder.decode(part, { stream: true }));
      if (part.byteLength < value.byteLength) { truncated = true; break; }
    }
    chunks.push(decoder.decode());
    return { body: chunks.join(''), byteLength, truncated, binary: false };
  } finally {
    signal.removeEventListener('abort', abortRead);
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** 单次 fetch；请求头到正文读取共用超时和取消信号，并始终清理监听。 */
export async function sendApiRequest(request, { signal, timeoutMs = 30_000, fetchImpl = globalThis.fetch, responseLimit = MAX_API_RESPONSE_BYTES } = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60_000) throw new Error('超时时间无效，请选择 60 秒以内。');
  if (!Number.isInteger(responseLimit) || responseLimit <= 0 || responseLimit > MAX_API_RESPONSE_BYTES) throw new Error('响应预览大小无效。');
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const started = performance.now();
  try {
    if (controller.signal.aborted) throw new Error('请求已取消。');
    const response = await fetchImpl(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: controller.signal,
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      // 不自动重定向，避免把用户配置的请求发送到另一个目标地址。
      redirect: 'error',
    });
    if (controller.signal.aborted) { releaseBody(response.body); throw new Error('请求已取消。'); }
    const contentType = response.headers.get('content-type') || '';
    const contentLength = response.headers.get('content-length') || '';
    const body = await readBody(response, contentType, responseLimit, controller.signal);
    if (controller.signal.aborted) throw new Error('请求已取消。');
    // 浏览器只暴露允许读取的响应头；额外限制预览大小。
    const headers = [];
    let headerLength = 0;
    let headersTruncated = false;
    for (const [key, value] of response.headers.entries()) {
      if (headers.length >= 100 || headerLength + key.length + value.length > 64 * 1024) { headersTruncated = true; break; }
      headers.push([key, value]);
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
      ...body,
    };
  } catch (error) {
    if (timedOut) throw new Error('请求超时，请确认接口可用，或调整超时时间。');
    if (signal?.aborted || controller.signal.aborted) throw new Error('请求已取消。');
    // 浏览器不会向脚本暴露跨域请求失败的详细原因，不能将所有失败称为 CORS。
    if (error instanceof TypeError) throw new Error('浏览器无法读取接口响应。请检查网络、请求地址、目标服务的 CORS 配置及是否发生重定向。');
    throw new Error('读取接口响应失败，请检查网络或服务状态后重试。');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/**
 * 格式化只改变 JSON 空白，不改写数值、重复键、转义字符或键顺序。
 * 先校验 JSON 再按字符排版；格式化输出也有大小上限，避免深层对象造成过大缩进。
 */
export function formatApiResponse(response) {
  const raw = response?.body ?? '';
  if (!raw || response.truncated || response.binary) return { text: raw, formatted: false };
  try { JSON.parse(raw); }
  catch { return { text: raw, formatted: false }; }
  let depth = 0;
  let inString = false;
  let escaped = false;
  let result = '';
  const append = text => {
    result += text;
    if (result.length > MAX_API_RESPONSE_BYTES * 2) throw new Error();
  };
  // 空对象、空数组保持紧凑；字符串内的任意字符原样保留。
  const nextNonSpace = index => {
    while (index < raw.length && /\s/.test(raw[index])) index++;
    return index;
  };
  try {
    for (let index = 0; index < raw.length; index++) {
      const char = raw[index];
      if (inString) {
        append(char);
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
      } else if (char === '"') {
        inString = true;
        append(char);
      } else if (char === '{' || char === '[') {
        const next = nextNonSpace(index + 1);
        if ((char === '{' && raw[next] === '}') || (char === '[' && raw[next] === ']')) {
          append(char + raw[next]); index = next;
        } else {
          if (++depth > 100) throw new Error();
          append(char + '\n' + '  '.repeat(depth));
        }
      } else if (char === '}' || char === ']') {
        append('\n' + '  '.repeat(--depth) + char);
      } else if (char === ',') append(',\n' + '  '.repeat(depth));
      else if (char === ':') append(': ');
      else if (!/\s/.test(char)) append(char);
    }
  } catch { return { text: raw, formatted: false }; }
  return { text: result, formatted: true };
}
