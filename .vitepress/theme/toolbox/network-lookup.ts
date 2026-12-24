/**
 * 外部查询适配层：构建固定服务地址、校验公开 IP / 域名，并规范化响应。
 * 请求不携带登录凭据。自动选择模式仅在显式提交后逐一尝试已列出的服务，不对同一服务重试。
 * 超时与主动取消共用 AbortController，最终统一清理监听。
 */
interface ILookupProvider {
  name: string;
  endpoint: string;
  documentation: string;
  currentEndpoint?: string;
  accept?: string;
}

interface IIpLookupResult {
  ip: string;
  country: string;
  region: string;
  city: string;
  company: string;
  asn: string;
  timezone: string;
}

interface IDnsRecord {
  name: string;
  type: string;
  ttl: number;
  value: string;
}

interface IDnsLookupResult {
  status: number;
  statusName: string;
  records: IDnsRecord[];
  authenticated: boolean;
  truncated: boolean;
}

/** 未校验的 JSON 仅在完成字段检查后才能写入查询结果。 */
interface ILookupFetchOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  accept?: string;
}

interface ILookupAttempt<Key extends string = string> {
  key: Key;
  name: string;
  index: number;
  total: number;
}

interface ILookupOptions<Key extends string = string> extends Omit<ILookupFetchOptions, "accept"> {
  onAttempt?: (attempt: ILookupAttempt<Key>) => void;
}

interface ILookupResponse<Key extends string, Result> {
  result: Result;
  source: Key;
  provider: string;
  attempts: number;
}

// 公共服务的浏览器跨域支持、额度和可用性各不相同，全部使用固定 HTTPS 入口。
const IP_SOURCES = {
  ip258: {
    name: "IP258（国内）",
    endpoint: "https://ip258.cn/api/ip_api.php",
    documentation: "https://ip258.cn/api-doc/ip-api.php"
  },
  i5p: {
    name: "I5P（中文）",
    endpoint: "https://www.i5p.com/api/ip",
    currentEndpoint: "https://www.i5p.com/api/myip",
    documentation: "https://www.i5p.com/zh/apidoc"
  },
  ipwho: {
    name: "IPWhois（海外）",
    endpoint: "https://ipwho.is/",
    documentation: "https://ipwhois.io/documentation"
  },
  ipsb: {
    name: "IP.SB",
    endpoint: "https://api.ip.sb/geoip",
    documentation: "https://ip.sb/api/"
  },
  freeipapi: {
    name: "Free IP API",
    endpoint: "https://free.freeipapi.com/api/v1/json",
    documentation: "https://freeipapi.com/docs/api-reference/get-ip-info"
  },
  ipapi: {
    name: "ipapi.is",
    endpoint: "https://api.ipapi.is/",
    documentation: "https://ipapi.is/free-tier.html"
  }
} satisfies Record<string, ILookupProvider>;

const IP_SOURCE = IP_SOURCES.ipapi;

const DNS_SOURCES = {
  aliyun: {
    name: "阿里公共 DNS",
    endpoint: "https://dns.alidns.com/resolve",
    documentation: "https://www.alidns.com/",
    accept: "application/json"
  },
  google: {
    name: "Google Public DNS",
    endpoint: "https://dns.google/resolve",
    documentation: "https://developers.google.com/speed/public-dns/docs/doh/json?hl=zh-cn",
    accept: "application/json"
  },
  cloudflare: {
    name: "Cloudflare 1.1.1.1",
    endpoint: "https://cloudflare-dns.com/dns-query",
    documentation: "https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/",
    accept: "application/dns-json"
  }
} satisfies Record<string, ILookupProvider>;

const DNS_TYPES = [
  "A",
  "AAAA",
  "CNAME",
  "MX",
  "TXT",
  "NS",
  "SOA",
  "CAA",
  "SRV"
] as const;

type TIpSource = keyof typeof IP_SOURCES;
type TDnsSource = keyof typeof DNS_SOURCES;
type TQuerySource = "auto" | "auto-overseas" | TIpSource | TDnsSource;
type TDnsType = typeof DNS_TYPES[number];

const DNS_TYPE_NAMES: Partial<Record<number, string>> = {
  1: "A",
  2: "NS",
  5: "CNAME",
  6: "SOA",
  12: "PTR",
  15: "MX",
  16: "TXT",
  28: "AAAA",
  33: "SRV",
  257: "CAA"
};

/**
 * 验证 IPv4 的格式和数值范围，拒绝省略段和前导零。
 * @param input 待检查的地址。
 * @returns 四个十进制数值，格式不正确时返回 null。
 */
function ipv4Octets(input: string): number[] | null {
  if (!(/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/).test(input)) {
    return null;
  }

  const bytes = input.split(".").map(Number);

  return bytes.every(n => {
    return n >= 0 && n <= 255;
  }) ? bytes : null;
}

/**
 * 本地校验适合归属地查询的公网地址，不连接用户输入的地址。
 * @param input 用户输入或查询服务返回的单个地址。
 * @returns 规范化的公网 IPv4 或 IPv6 地址。
 */
function normalizePublicIp(input: string): string {
  const text = String(input ?? "").trim();

  const bytes = ipv4Octets(text);

  if (bytes) {
    const [
      a,
      b,
      c
    ] = bytes;

    if (a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2))
      || (a === 198 && (b === 18 || b === 19))
      || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) {
      throw new Error("请输入公网 IP 地址，私有、回环及保留地址无法查询归属地。");
    }

    return text;
  }

  if (text.includes(":") && (/^[0-9a-f:.]+$/i).test(text)) {
    let normalized;

    try {
      normalized = new URL(`https://[${text}]/`).hostname.slice(1, -1);
    } catch {
      throw new Error("请输入有效的 IPv4 或 IPv6 地址。");
    }

    const first = Number.parseInt(normalized.split(":", 1)[0], 16);

    if (!(first >= 0x20_00 && first <= 0x3F_FF) || (/^2001:db8(?::|$)/i).test(normalized)
      || (/^3fff(?::|$)/i).test(normalized)) {
      throw new Error("请输入公网 IP 地址，私有、回环及保留地址无法查询归属地。");
    }

    return normalized;
  }

  throw new Error("请输入有效的 IPv4 或 IPv6 地址。");
}

/**
 * 根据指定服务的接口形式编码单个公网地址。
 * @param ip 待查地址，空字符串表示当前出口 IP。
 * @param source IP 查询服务标识。
 * @returns 固定服务的完整请求地址。
 */
function buildIpLookupUrl(ip = "", source: TIpSource = "ipapi"): string {
  if (!Object.hasOwn(IP_SOURCES, source)) {
    throw new Error("请选择有效的 IP 服务。");
  }

  const provider: ILookupProvider = IP_SOURCES[source];

  const url = new URL(ip === "" && provider.currentEndpoint ? provider.currentEndpoint : provider.endpoint);

  if (ip !== "") {
    const address = normalizePublicIp(ip);

    if (source === "ipapi") {
      url.searchParams.set("q", address);
    } else if (source === "ip258" || source === "i5p") {
      url.searchParams.set("ip", address);
    } else {

      // IPWhois 的入口已经带有尾部斜线，避免生成双斜线；IPv6 仍由 URL 安全编码。
      url.pathname = `${url.pathname.replace(/\/$/, "")}/${encodeURIComponent(address)}`;
    }
  }

  return url.href;
}

/**
 * 校验公开域名，允许国际化域名和常用下划线标签。
 * @param input 用户输入的域名，不包含协议、端口或路径。
 * @returns 规范化后的完整域名。
 */
function normalizeDnsName(input: string): string {
  const text = String(input ?? "").trim().replaceAll(/[。．｡]/g, ".");

  if (!text || text.length > 253 || !(/^[\p{L}\p{M}\p{N}_.-]+$/u).test(text)) {
    throw new Error("请输入完整域名，例如 example.com，不含协议、路径或端口。");
  }

  let name;

  try {
    name = new URL(`https://${text}/`).hostname.toLowerCase();
  } catch {
    throw new Error("域名格式无效，请检查输入。");
  }

  const labels = name.replace(/\.$/, "").split(".");

  const suffix = labels.at(-1) ?? "";

  if (labels.length < 2 || labels.some(label => {
    return !(/^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/).test(label);
  })
    || labels.join(".").length > 253 || (/^\d+$/).test(suffix)) {
    throw new Error("请输入有效的完整域名，例如 example.com。");
  }

  if ([
    "local",
    "localhost",
    "internal",
    "lan",
    "home"
  ].includes(suffix) || labels.join(".").endsWith(".home.arpa") || labels.join(".") === "home.arpa") {
    throw new Error("本地或内部域名不适用于公开 DNS 查询，请勿发送内部域名。");
  }

  return name;
}

/**
 * 为指定服务构建一次域名解析请求。
 * @param name 完整域名。
 * @param type DNS 记录类型，默认 A。
 * @param source DNS 服务标识。
 * @returns 固定解析服务的完整请求地址。
 */
function buildDnsLookupUrl(name: string, type: TDnsType = "A", source: TDnsSource = "google"): string {
  if (!DNS_TYPES.includes(type)) {
    throw new Error("请选择支持的 DNS 记录类型。");
  }

  if (!Object.hasOwn(DNS_SOURCES, source)) {
    throw new Error("请选择有效的 DNS 服务。");
  }

  const url = new URL(DNS_SOURCES[source].endpoint);

  url.searchParams.set("name", normalizeDnsName(name));
  url.searchParams.set("type", type);

  // 避免将客户端子网信息传递给权威域名服务器。
  if (source === "google") {
    url.searchParams.set("edns_client_subnet", "0.0.0.0/0");
  }

  return url.href;
}

/**
 * 判断外部响应是否允许按字段名访问。
 * @param value 未经过校验的 JSON 值。
 * @returns 非空对象时可逐字段校验内容。
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

/**
 * 保留响应中的可读文本，并为缺失字段提供占位符。
 * @param value 查询服务提供的单个字段。
 * @returns 原始文本或占位符。
 */
function readableField(value: unknown): string {
  return typeof value === "string" && value.trim() ? value : "—";
}

/**
 * 将自治系统编号和可选的组织名称组合成展示文本。
 * @param number 可能带 AS 前缀的编号。
 * @param organization 服务商返回的组织名称。
 * @returns 格式化后的 ASN，编号不可用时返回 null。
 */
function formatAsn(number: unknown, organization: unknown): string | null {
  const digits = String(number ?? "").trim().replace(/^AS/i, "");

  if (!(/^\d+$/).test(digits)) {
    return null;
  }

  return `AS${digits}${typeof organization === "string" && organization.trim() ? ` ${organization.trim()}` : ""}`;
}

/**
 * 校验不同服务的业务状态和地址，提取统一的 IP 归属字段。
 * @param data 需要按来源校验的原始 JSON 数据。
 * @param source IP 查询服务标识。
 * @returns 规范化后的 IP 地址和可用归属信息。
 */
function parseIpLookup(data: unknown, source: TIpSource = "ipapi"): IIpLookupResult {
  if (!isRecord(data)) {
    throw new Error("IP 服务返回了无效结果。");
  }

  if (data.is_bogon === true || data.reserved === true) {
    throw new Error("该 IP 为非公网或保留地址，没有可查询的归属信息。");
  }

  // 国内 IP258 和中文 I5P 使用业务状态码及嵌套 data，HTTP 200 并不一定代表查询成功。
  if (source === "ip258" || source === "i5p") {
    const successCode = source === "ip258" ? 200 : 0;

    const code = Number(data.code);

    if (code === 429) {
      throw new Error("查询服务已达到频率限制，请稍后再试。");
    }

    if (code === 401 || code === 403) {
      throw new Error("查询服务限制了当前请求（权限、额度或访问限制）。");
    }

    const detail = data.data;

    if (data.code == null || code !== successCode || !isRecord(detail) || typeof detail.ip !== "string") {
      throw new Error("IP 服务未返回可用的查询结果，请稍后重试。");
    }

    const result = {
      ip: normalizePublicIp(detail.ip),
      country: readableField(detail.country),
      region: readableField(detail.prov || detail.province),
      city: readableField(detail.city),
      company: readableField(detail.isp || detail.as_name),
      asn: readableField(formatAsn(detail.ip_asn || detail.asn, detail.as_name)),
      timezone: readableField(detail.timezone)
    };

    return result;
  }

  const ip = source === "freeipapi" ? data.ipAddress : data.ip;

  if (data.error || (source === "ipwho" && data.success !== true) || typeof ip !== "string") {
    throw new Error("IP 服务未返回可用的查询结果，请稍后重试。");
  }

  // 校验服务返回的地址，空值或非公网地址都不能作为成功结果。
  const normalizedIp = normalizePublicIp(ip);

  // 各服务的归属信息字段不同；仅展示所需数据，不把额外属性写入界面。
  if (source === "ipwho") {
    const connection = isRecord(data.connection) ? data.connection : undefined;

    const timezone = isRecord(data.timezone) ? data.timezone : undefined;

    return {
      ip: normalizedIp,
      country: readableField(data.country),
      region: readableField(data.region),
      city: readableField(data.city),
      company: readableField(connection?.isp || connection?.org),
      asn: readableField(formatAsn(connection?.asn, connection?.org)),
      timezone: readableField(timezone?.id)
    };
  }

  if (source === "freeipapi") {
    return {
      ip: normalizedIp,
      country: readableField(data.countryName),
      region: readableField(data.regionName),
      city: readableField(data.cityName),
      company: readableField(data.asnOrganization),
      asn: readableField(formatAsn(data.asn, data.asnOrganization)),

      // country timeZones 可能覆盖多个地区，不能将第一项误当作该 IP 的精确时区。
      timezone: readableField(data.timeZone || data.timezone || (Array.isArray(data.timeZones) && data.timeZones.length === 1 ? data.timeZones[0] : null))
    };
  }

  if (source === "ipsb") {
    return {
      ip: normalizedIp,
      country: readableField(data.country),
      region: readableField(data.region),
      city: readableField(data.city),
      company: readableField(data.isp || data.organization || data.asn_organization),
      asn: readableField(formatAsn(data.asn, data.asn_organization)),
      timezone: readableField(data.timezone)
    };
  }

  // ipapi.is 同时兼容旧版嵌套字段与新版匿名扁平字段。
  const location = isRecord(data.location) ? data.location : data;

  const company = typeof data.company === "string" ? data.company : (isRecord(data.company) && data.company.name) || data.company_name;

  let asn: string | null = null;

  if (typeof data.asn === "string") {
    ({
      asn
    } = data);
  } else if (isRecord(data.asn) && data.asn.asn) {
    asn = `AS${data.asn.asn} ${data.asn.org || ""}`.trim();
  } else if (data.asn_num) {
    asn = `AS${data.asn_num} ${data.asn_org || ""}`.trim();
  }

  return {
    ip: normalizedIp,
    country: readableField(location.country || data.cc),
    region: readableField(location.region || location.state),
    city: readableField(location.city),
    company: readableField(company),
    asn: readableField(asn),
    timezone: readableField(location.timezone)
  };
}

/**
 * 校验 DNS 应答中的整数，保留未知记录类型和状态码的原始数值。
 * @param value 未经校验的状态码、记录类型或 TTL。
 * @returns 输入为整数时返回 true。
 */
function isDnsInteger(value: unknown): value is number {
  // eslint-disable-next-line unicorn/prefer-number-is-safe-integer -- 沿用现有协议校验，保留超出安全整数范围的未知类型展示。
  return Number.isInteger(value);
}

/**
 * 将合法 DNS 应答记录转换为界面字段，跳过缺失字段或 TTL 不合法的记录。
 * @param answer 未经校验的 Answer 字段。
 * @returns 可供展示的有序记录列表。
 */
function parseDnsRecords(answer: unknown): IDnsRecord[] {
  if (!Array.isArray(answer)) {
    return [];
  }

  const records: IDnsRecord[] = [];

  for (const record of answer) {
    if (!isRecord(record) || typeof record.name !== "string" || typeof record.data !== "string"
      || !isDnsInteger(record.type) || !isDnsInteger(record.TTL) || record.TTL < 0) {
      continue;
    }

    records.push({
      name: record.name,
      type: DNS_TYPE_NAMES[record.type] || `TYPE${record.type}`,
      ttl: record.TTL,
      value: record.data
    });
  }

  return records;
}

/**
 * 单独解析 DNS 协议状态，HTTP 成功时仍可能返回 NXDOMAIN 或 SERVFAIL。
 * @param data 查询服务返回的 JSON。
 * @returns 应答状态、记录、认证和截断标志。
 */
function parseDnsLookup(data: unknown): IDnsLookupResult {
  if (!isRecord(data) || !isDnsInteger(data.Status)) {
    throw new Error("DNS 服务返回了无效结果。");
  }

  const status = data.Status;

  const records = parseDnsRecords(data.Answer);

  const statuses: Partial<Record<number, string>> = {
    0: "NOERROR",
    1: "FORMERR",
    2: "SERVFAIL",
    3: "NXDOMAIN",
    4: "NOTIMP",
    5: "REFUSED"
  };

  return {
    status,
    statusName: statuses[status] || `RCODE ${status}`,
    records,
    authenticated: data.AD === true,
    truncated: data.TC === true
  };
}

/**
 * 发起一次不带凭据的查询，响应体读取也受超时和主动取消限制。
 * @param url 已构建的查询地址。
 * @param options 取消信号、响应格式、超时毫秒数和网络实现。
 * @returns 尚待业务校验的 JSON 数据。
 */
async function fetchLookupJson(url: string, options: ILookupFetchOptions = {}): Promise<unknown> {
  const {
    signal,
    accept = "application/json",
    timeoutMs = 12_000,
    fetchImpl = fetch
  } = options;

  const controller = new AbortController();

  let timedOut = false;

  /**
   * 将主动取消转给当前请求。
   * @returns {void} 无返回值
   */
  const abort = (): void => {
    controller.abort();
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

  try {
    if (signal?.aborted) {
      throw new Error("已取消查询。");
    }

    let response;

    try {
      response = await fetchImpl(url, {
        method: "GET",
        headers: {
          Accept: accept
        },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal: controller.signal
      });
    } catch {
      throw new Error("无法连接查询服务（网络不可达或跨域限制）。");
    }

    if (response.status === 429) {
      throw new Error("查询服务已达到频率限制，请稍后再试。");
    }

    if (!response.ok) {
      throw new Error(`查询服务暂不可用（HTTP ${response.status}），请稍后重试。`);
    }

    try {
      return await response.json();
    } catch {
      throw new Error("查询服务返回了无法读取的结果，请稍后重试。");
    }
  } catch (error) {
    if (timedOut) {
      throw new Error("查询超时，请检查网络或稍后重试。", {
        cause: error
      });
    }

    if (signal?.aborted) {
      throw new Error("已取消查询。", {
        cause: error
      });
    }

    throw error;
  } finally {

    // 成功、失败、取消都必须清理计时器，避免完成后再次触发中止。
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/**
 * 校验所选服务，自动模式按白名单的声明顺序查找。
 * @param sources 可用服务的配置表。
 * @param source 所选服务标识或 auto。
 * @returns 查询时依次尝试的服务标识。
 */
function lookupSourceKeys<Key extends string>(sources: Record<Key, unknown>, source = "auto"): Key[] {
  if (source === "auto") {
    return Object.keys(sources) as Key[];
  }

  if (!Object.hasOwn(sources, source)) {
    throw new Error("请选择有效的查询服务。");
  }

  return [
    source as Key
  ];
}

/**
 * 按用户选择的国内或海外优先顺序排列 IP 服务。
 * @param source 服务标识或自动选择策略。
 * @returns 依次尝试的 IP 服务标识。
 */
function lookupIpSourceKeys(source: TQuerySource = "auto"): TIpSource[] {
  if (source === "auto-overseas") {
    return [
      "ipwho",
      "ipsb",
      "freeipapi",
      "ipapi",
      "ip258",
      "i5p"
    ];
  }

  return lookupSourceKeys(IP_SOURCES, source);
}

/**
 * 按顺序尝试服务，成功或取消后不再请求其他服务。
 * @param sources 服务配置表。
 * @param keys 待尝试的服务标识。
 * @param buildUrl 根据服务标识构建请求地址。
 * @param parseResult 校验并规范化响应。
 * @param options 超时、取消、网络实现和进度回调配置。
 * @returns 成功的结果、服务标识、服务名称及尝试次数。
 */
async function lookupFromSources<Key extends string, Result>(
    sources: Record<Key, ILookupProvider>,
    keys: Key[],
    buildUrl: (key: Key) => string,
    parseResult: (data: unknown, key: Key) => Result,
    options: ILookupOptions<Key>
): Promise<ILookupResponse<Key, Result>> {
  const {
    signal, fetchImpl, onAttempt, timeoutMs = keys.length > 1 ? 6500 : 12_000
  } = options;

  const errors: string[] = [];

  for (const [
    index,
    key
  ] of keys.entries()) {
    if (signal?.aborted) {
      throw new Error("已取消查询。");
    }

    const provider = sources[key];

    onAttempt?.({
      key,
      name: provider.name,
      index: index + 1,
      total: keys.length
    });

    try {
      // eslint-disable-next-line no-await-in-loop -- 只有上一服务失败后才允许请求下一服务，避免并行发送用户输入。
      const data = await fetchLookupJson(buildUrl(key), {
        signal,
        fetchImpl,
        timeoutMs,
        accept: provider.accept
      });

      if (signal?.aborted) {
        throw new Error("已取消查询。");
      }

      return {
        result: parseResult(data, key),
        source: key,
        provider: provider.name,
        attempts: index + 1
      };
    } catch (error) {
      if (signal?.aborted) {
        throw new Error("已取消查询。", {
          cause: error
        });
      }

      errors.push(`${provider.name}：${error instanceof Error ? error.message : "查询失败。"}`);
    }
  }

  throw new Error(`${errors.join("；")} ${keys.length > 1 ? "所有已列出的服务均查询失败，请检查网络或稍后重试。" : "可尝试切换查询服务。"}`);
}

/**
 * 查询单个公网 IP，校验返回地址与请求地址一致。
 * @param ip 待查地址，空字符串表示当前出口 IP。
 * @param source 服务标识或自动选择策略。
 * @param options 查询超时、取消和进度回调配置。
 * @returns IP 归属结果及最终采用的服务信息。
 */
function lookupIp(ip = "", source: TQuerySource = "auto", options: ILookupOptions<TIpSource> = {}): Promise<ILookupResponse<TIpSource, IIpLookupResult>> {
  const address = ip === "" ? "" : normalizePublicIp(ip);

  const keys = lookupIpSourceKeys(source);

  return lookupFromSources(IP_SOURCES, keys, key => {
    return buildIpLookupUrl(address, key);
  }, (data, key) => {
    const result = parseIpLookup(data, key);

    if (address && result.ip !== address) {
      throw new Error("IP 服务返回的地址与查询地址不一致。");
    }

    // 免费服务可能省略部分字段，保留有效归属地；仅有 IP 回显却没有任何归属信息时才尝试下一源。
    if ([
      result.country,
      result.region,
      result.city,
      result.company,
      result.asn
    ].every(value => {
      return value === "—";
    })) {
      throw new Error("IP 服务未提供归属信息，可切换其他查询服务。");
    }

    return result;

  // 自动查询单源等待 5 秒，避免不可达的服务长时间阻塞；手动查询仍允许 12 秒。
  }, {
    ...options,
    timeoutMs: options.timeoutMs ?? (keys.length > 1 ? 5000 : 12_000)
  });
}

/**
 * 查询 DNS 记录，自动模式下仅对 SERVFAIL 和 REFUSED 协议状态切换服务。
 * @param name 完整域名。
 * @param type DNS 记录类型，默认 A。
 * @param source 服务标识或自动选择策略。
 * @param options 查询超时、取消和进度回调配置。
 * @returns DNS 解析结果及最终采用的服务信息。
 */
function lookupDns(name: string, type: TDnsType = "A", source: TQuerySource = "auto", options: ILookupOptions<TDnsSource> = {}): Promise<ILookupResponse<TDnsSource, IDnsLookupResult>> {
  const domain = normalizeDnsName(name);

  // 保留域名优先校验的错误顺序。
  const supported = DNS_TYPES.includes(type);

  if (!supported) {
    throw new Error("请选择支持的 DNS 记录类型。");
  }

  const keys = lookupSourceKeys(DNS_SOURCES, source);

  return lookupFromSources(DNS_SOURCES, keys, key => {
    return buildDnsLookupUrl(domain, type, key);
  }, data => {
    const result = parseDnsLookup(data);

    if (source === "auto" && [
      2,
      5
    ].includes(result.status)) {
      throw new Error(`DNS 服务返回 ${result.statusName}（${result.status}）。`);
    }

    return result;
  }, options);
}

export type {
  TIpSource, TDnsSource, TQuerySource, TDnsType, IIpLookupResult, IDnsRecord, IDnsLookupResult,
  ILookupFetchOptions, ILookupAttempt, ILookupOptions, ILookupResponse
};
export {
  IP_SOURCES, IP_SOURCE, DNS_SOURCES, DNS_TYPES, normalizePublicIp, buildIpLookupUrl, normalizeDnsName,
  buildDnsLookupUrl, parseIpLookup, parseDnsLookup, fetchLookupJson, lookupSourceKeys, lookupIpSourceKeys, lookupIp, lookupDns
};
