/**
 * URL 查询模型：保留地址和片段的原始形式，查询项解码为有序键值对。
 * 不使用对象存参数，以免丢失重复键；重建时统一按表单查询编码规则编码。
 */

/** 查询项使用有序列表，保留空名称和重复项。 */
interface IQueryParam {
  key: string;
  value: string;
}

/** 编辑界面可通过泛型为每个查询项补充稳定标识。 */
interface IUrlQuery<Param extends IQueryParam = IQueryParam> {
  base: string;
  fragment: string;
  hasFragment: boolean;
  hadQuery: boolean;
  queryOnly: boolean;
  prefixQuery: boolean;
  params: Param[];
}

const MAX_URL_LENGTH = 100_000;

const MAX_URL_PARAMS = 500;

const hasScheme = /^[a-z][a-z0-9+.-]*:/i;

const httpScheme = /^https?:\/\//i;

/**
 * 校验输入类型和字符数上限。
 * @param value 待校验的值。
 * @param label 错误提示中的字段名称。
 * @returns {void} 无返回值
 */
function assertText(value: unknown, label: string): asserts value is string {
  const isText = typeof value === "string";

  if (!isText) {
    throw new Error(`${label}必须是文本。`);
  }

  if (value.length > MAX_URL_LENGTH) {
    throw new Error(`${label}不能超过 ${MAX_URL_LENGTH.toLocaleString()} 个字符。`);
  }
}

/**
 * 检查 URL 和请求头中不可接受的 ASCII 控制字符。
 * @param value 待检查的原始文本。
 * @returns 包含 C0 控制字符或 DEL 时返回 true。
 */
function hasAsciiControl(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0);

    if (code !== undefined && (code < 32 || code === 127)) {
      return true;
    }
  }

  return false;
}

/**
 * 校验地址主体，防止参数或片段混入地址栏。
 * @param base 未经规范化的原始地址。
 * @returns {void} 无返回值
 */
function validateBase(base: string): void {
  assertText(base, "地址");

  if ((/[?#]/).test(base)) {
    throw new Error("地址部分不能包含 ? 或 #，请在参数或片段区域编辑。");
  }

  if (hasAsciiControl(base)) {
    throw new Error("地址部分不能包含控制字符。");
  }

  const candidate = base.trimStart();

  if (hasScheme.test(candidate) && !httpScheme.test(candidate)) {
    throw new Error("仅支持 HTTP / HTTPS、协议相对地址、相对路径或查询参数。");
  }

  if (httpScheme.test(candidate) || candidate.startsWith("//")) {

    // 只校验主机部分，保留用户输入的原始地址。
    const absolute = candidate.startsWith("//") ? `https:${candidate}` : candidate;

    const authority = absolute.match(/^https?:\/\/([^/\\]+)/i)?.[1];

    try {
      if (!authority || !new URL(absolute).hostname) {
        throw new Error("缺少主机名。");
      }
    } catch {
      throw new Error("请输入有效的 HTTP / HTTPS 地址。");
    }
  }
}

/**
 * 区分没有前导问号的查询串和含等号的路径。
 * @param head 第一个问号或片段之前的内容。
 * @returns 输入符合裸查询串形式时返回 true。
 */
function looksLikeBareQuery(head: string): boolean {
  if (hasScheme.test(head.trimStart()) || head.startsWith("/")) {
    return false;
  }

  const firstSeparator = head.search(/[=&]/);

  // 保留 api/items=active 这类路径，显式的前导问号可以消除歧义。
  return firstSeparator >= 0 && !head.slice(0, firstSeparator).includes("/");
}

/**
 * 拒绝孤立的 UTF-16 代理项，避免 URLSearchParams 静默替换输入字符。
 * @param value 待验证的参数名或值。
 * @returns {void} 无返回值
 */
function assertUnicode(value: string): void {
  encodeURIComponent(value);
}

/**
 * 按表单编码规则解码名称或值，将加号还原为空格。
 * @param value 已编码的单个参数分量。
 * @returns 校验后的原始文本。
 */
function decodeQueryPart(value: string): string {
  const decoded = decodeURIComponent(value.replaceAll("+", " "));

  assertUnicode(decoded);

  return decoded;
}

/**
 * 按输入顺序解析查询项，保留重复名称与空值。
 * @param query 不含问号和片段的查询串。
 * @returns 有序的查询参数。
 */
function parseParams(query: string): IQueryParam[] {
  const params: IQueryParam[] = [];

  for (const field of query.split("&")) {

    // 跳过连续分隔符产生的空项，单独的等号表示空名和空值。
    if (!field) {
      continue;
    }

    if (params.length >= MAX_URL_PARAMS) {
      throw new Error(`最多支持 ${MAX_URL_PARAMS} 个查询参数，请减少参数数量。`);
    }

    const equals = field.indexOf("=");

    try {
      params.push({
        key: decodeQueryPart(equals === -1 ? field : field.slice(0, equals)),
        value: decodeQueryPart(equals === -1 ? "" : field.slice(equals + 1))
      });
    } catch {
      throw new Error(`第 ${params.length + 1} 个参数存在无效的百分号编码或 UTF-8 字符。`);
    }
  }

  return params;
}

/**
 * 拆分 URL、相对路径或裸查询串，仅解码查询参数。
 * @param input 用户输入的完整文本。
 * @returns 用于编辑和重建的地址、参数与片段。
 */
function parseUrlQuery(input: string): IUrlQuery {
  assertText(input, "输入内容");
  const hashIndex = input.indexOf("#");

  const hasFragment = hashIndex !== -1;

  const source = hasFragment ? input.slice(0, hashIndex) : input;

  const fragment = hasFragment ? input.slice(hashIndex + 1) : "";

  const questionIndex = source.indexOf("?");

  const head = questionIndex === -1 ? source : source.slice(0, questionIndex);

  const explicitQuery = source.startsWith("?");

  const bareQuery = !explicitQuery && looksLikeBareQuery(head);

  const queryOnly = explicitQuery || bareQuery;

  const hadQuery = queryOnly || questionIndex !== -1;

  const base = queryOnly ? "" : head;

  const query = bareQuery ? source : (questionIndex === -1 ? "" : source.slice(questionIndex + 1));

  validateBase(base);

  return {
    base,
    fragment,
    hasFragment,
    hadQuery,
    queryOnly,
    prefixQuery: !bareQuery,
    params: parseParams(query)
  };
}

/**
 * 重建编辑后的地址，保留重复键、顺序和原有的空问号或片段标记。
 * @param draft 待编码的地址各部分，未填写的字段沿用默认值。
 * @returns 编码后的地址或查询串。
 */
function buildUrlQuery(draft: Partial<IUrlQuery> = {}): string {
  const {
    base = "",
    fragment = "",
    hasFragment = false,
    hadQuery = false,
    queryOnly = false,
    prefixQuery = true,
    params = []
  } = draft;

  validateBase(base);
  assertText(fragment, "片段");

  if (!Array.isArray(params)) {
    throw new TypeError("查询参数格式不正确。");
  }

  if (params.length > MAX_URL_PARAMS) {
    throw new Error(`最多支持 ${MAX_URL_PARAMS} 个查询参数，请减少参数数量。`);
  }

  let totalLength = base.length + fragment.length;

  const query = new URLSearchParams();

  for (const [
    index,
    param
  ] of params.entries()) {
    if (!param || typeof param.key !== "string" || typeof param.value !== "string") {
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

  const needsQuestion = hasQuery && (base !== "" || !queryOnly || prefixQuery);

  const result = base + (needsQuestion ? "?" : "") + query.toString() +
    (hasFragment || fragment !== "" ? `#${fragment}` : "");

  assertText(result, "生成结果");

  return result;
}

export type {
  IQueryParam, IUrlQuery
};
export {
  MAX_URL_LENGTH, MAX_URL_PARAMS, parseUrlQuery, buildUrlQuery, hasAsciiControl
};
