/**
 * URL 查询模型：保留地址和片段的原始形式，查询项解码为有序键值对。
 * 不使用对象存参数，以免丢失重复键；重建时统一按表单查询编码规则编码。
 */
/** Local URL/query parsing. These helpers only process strings; they never navigate. */
export const MAX_URL_LENGTH = 100_000;
export const MAX_URL_PARAMS = 500;

const hasScheme = /^[a-z][a-z0-9+.-]*:/i;
const httpScheme = /^https?:\/\//i;

function assertText(value, label) {
  if (typeof value !== 'string') throw new Error(`${label}必须是文本。`);
  if (value.length > MAX_URL_LENGTH) {
    throw new Error(`${label}不能超过 ${MAX_URL_LENGTH.toLocaleString()} 个字符。`);
  }
}

function validateBase(base) {
  assertText(base, '地址');
  if (/[?#]/.test(base)) throw new Error('地址部分不能包含 ? 或 #，请在参数或片段区域编辑。');
  if (/[\u0000-\u001f\u007f]/.test(base)) throw new Error('地址部分不能包含控制字符。');
  const candidate = base.trimStart();
  if (hasScheme.test(candidate) && !httpScheme.test(candidate)) {
    throw new Error('仅支持 HTTP / HTTPS、协议相对地址、相对路径或查询参数。');
  }
  if (httpScheme.test(candidate) || candidate.startsWith('//')) {
    // Validate the authority without replacing the raw address with the normalized URL.
    const absolute = candidate.startsWith('//') ? 'https:' + candidate : candidate;
    const authority = absolute.match(/^https?:\/\/([^/\\]+)/i)?.[1];
    try {
      if (!authority || !new URL(absolute).hostname) throw new Error();
    } catch {
      throw new Error('请输入有效的 HTTP / HTTPS 地址。');
    }
  }
}

function looksLikeBareQuery(head) {
  if (hasScheme.test(head.trimStart()) || head.startsWith('/')) return false;
  const firstSeparator = head.search(/[=&]/);
  // Avoid treating paths such as api/items=active as a query. As with other
  // query-like strings, an explicit leading ? can disambiguate a bare query.
  return firstSeparator >= 0 && !head.slice(0, firstSeparator).includes('/');
}

function assertUnicode(value) {
  // URLSearchParams silently substitutes lone UTF-16 surrogates. Refuse to
  // alter an input that cannot be faithfully encoded instead.
  encodeURIComponent(value);
}

function decodeQueryPart(value) {
  const decoded = decodeURIComponent(value.replace(/\+/g, ' '));
  assertUnicode(decoded);
  return decoded;
}

function parseParams(query) {
  const params = [];
  for (const field of query.split('&')) {
    // Match URLSearchParams semantics: separators without a field are skipped;
    // a lone '=' is a valid empty key with an empty value.
    if (!field) continue;
    if (params.length >= MAX_URL_PARAMS) {
      throw new Error(`最多支持 ${MAX_URL_PARAMS} 个查询参数，请减少参数数量。`);
    }
    const equals = field.indexOf('=');
    try {
      params.push({
        key: decodeQueryPart(equals === -1 ? field : field.slice(0, equals)),
        value: decodeQueryPart(equals === -1 ? '' : field.slice(equals + 1)),
      });
    } catch {
      throw new Error(`第 ${params.length + 1} 个参数存在无效的百分号编码或 UTF-8 字符。`);
    }
  }
  return params;
}

/**
 * Parse a supplied URL, relative path or bare query. Query components use
 * form encoding (+ is a space), but the original base and fragment are kept.
 */
export function parseUrlQuery(input) {
  assertText(input, '输入内容');
  const hashIndex = input.indexOf('#');
  const hasFragment = hashIndex !== -1;
  const source = hasFragment ? input.slice(0, hashIndex) : input;
  const fragment = hasFragment ? input.slice(hashIndex + 1) : '';
  const questionIndex = source.indexOf('?');
  const head = questionIndex === -1 ? source : source.slice(0, questionIndex);
  const explicitQuery = source.startsWith('?');
  const bareQuery = !explicitQuery && looksLikeBareQuery(head);
  const queryOnly = explicitQuery || bareQuery;
  const hadQuery = queryOnly || questionIndex !== -1;
  const base = queryOnly ? '' : head;
  const query = bareQuery ? source : questionIndex === -1 ? '' : source.slice(questionIndex + 1);
  validateBase(base);
  return {
    base,
    fragment,
    hasFragment,
    hadQuery,
    queryOnly,
    prefixQuery: !bareQuery,
    params: parseParams(query),
  };
}

/**
 * Build from edited decoded fields. Duplicate keys and ordering are preserved,
 * and an original empty ? or # marker may be retained via the boolean flags.
 */
export function buildUrlQuery({
  base = '',
  fragment = '',
  hasFragment = false,
  hadQuery = false,
  queryOnly = false,
  prefixQuery = true,
  params = [],
} = {}) {
  validateBase(base);
  assertText(fragment, '片段');
  if (!Array.isArray(params)) throw new Error('查询参数格式不正确。');
  if (params.length > MAX_URL_PARAMS) {
    throw new Error(`最多支持 ${MAX_URL_PARAMS} 个查询参数，请减少参数数量。`);
  }

  let totalLength = base.length + fragment.length;
  const query = new URLSearchParams();
  for (const [index, param] of params.entries()) {
    if (!param || typeof param.key !== 'string' || typeof param.value !== 'string') {
      throw new Error(`第 ${index + 1} 个参数的名称和值必须是文本。`);
    }
    totalLength += param.key.length + param.value.length;
    if (totalLength > MAX_URL_LENGTH) {
      throw new Error(`内容不能超过 ${MAX_URL_LENGTH.toLocaleString()} 个字符。`);
    }
    try {
      assertUnicode(param.key);
      assertUnicode(param.value);
    } catch {
      throw new Error(`第 ${index + 1} 个参数包含无效的 Unicode 字符。`);
    }
    query.append(param.key, param.value);
  }

  const hasQuery = params.length > 0 || hadQuery;
  const needsQuestion = hasQuery && (base !== '' || !queryOnly || prefixQuery);
  const result = base + (needsQuestion ? '?' : '') + query.toString() +
    (hasFragment || fragment !== '' ? '#' + fragment : '');
  assertText(result, '生成结果');
  return result;
}
