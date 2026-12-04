/**
 * 外部查询适配层：构建固定服务地址、校验公开 IP / 域名，并规范化响应。
 * 请求不携带登录凭据。自动选择模式仅在显式提交后逐一尝试已列出的服务，不对同一服务重试。
 * 超时与主动取消共用 AbortController，最终统一清理监听。
 */
// 公共服务的浏览器跨域支持、额度和可用性各不相同，全部使用固定 HTTPS 入口。
export const IP_SOURCES = {
  ipsb: { name: 'IP.SB', endpoint: 'https://api.ip.sb/geoip', documentation: 'https://ip.sb/api/' },
  freeipapi: { name: 'Free IP API', endpoint: 'https://free.freeipapi.com/api/v1/json', documentation: 'https://freeipapi.com/docs/api-reference/get-ip-info' },
  ipapi: { name: 'ipapi.is', endpoint: 'https://api.ipapi.is/', documentation: 'https://ipapi.is/free-tier.html' }
};
export const IP_SOURCE = IP_SOURCES.ipapi;
export const DNS_SOURCES = {
  aliyun: {
    name: '阿里公共 DNS',
    endpoint: 'https://dns.alidns.com/resolve',
    documentation: 'https://www.alidns.com/',
    accept: 'application/json'
  },
  google: {
    name: 'Google Public DNS',
    endpoint: 'https://dns.google/resolve',
    documentation: 'https://developers.google.com/speed/public-dns/docs/doh/json?hl=zh-cn',
    accept: 'application/json'
  },
  cloudflare: {
    name: 'Cloudflare 1.1.1.1',
    endpoint: 'https://cloudflare-dns.com/dns-query',
    documentation: 'https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/',
    accept: 'application/dns-json'
  }
};
export const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA', 'CAA', 'SRV'];
const DNS_TYPE_NAMES = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 257: 'CAA' };

function ipv4Octets(input) {
  if (!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(input)) return null;
  const bytes = input.split('.').map(Number);
  return bytes.every(n => n >= 0 && n <= 255) ? bytes : null;
}

// Reject obvious non-public addresses locally, before the external request.
// 此处仅判定适合归属地查询的公网地址；不会向输入地址发起连接。
export function normalizePublicIp(input) {
  const text = String(input ?? '').trim();
  const bytes = ipv4Octets(text);
  if (bytes) {
    const [a, b, c] = bytes;
    if (a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2))
      || (a === 198 && (b === 18 || b === 19))
      || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) {
      throw new Error('请输入公网 IP 地址，私有、回环及保留地址无法查询归属地。');
    }
    return text;
  }

  if (text.includes(':') && /^[0-9a-f:.]+$/i.test(text)) {
    let normalized;
    try { normalized = new URL(`https://[${text}]/`).hostname.slice(1, -1); }
    catch { throw new Error('请输入有效的 IPv4 或 IPv6 地址。'); }
    const first = Number.parseInt(normalized.split(':')[0], 16);
    if (!(first >= 0x2000 && first <= 0x3fff) || /^2001:db8(?::|$)/i.test(normalized)
      || /^3fff(?::|$)/i.test(normalized)) {
      throw new Error('请输入公网 IP 地址，私有、回环及保留地址无法查询归属地。');
    }
    return normalized;
  }
  throw new Error('请输入有效的 IPv4 或 IPv6 地址。');
}

export function buildIpLookupUrl(ip = '', source = 'ipapi') {
  if (!Object.hasOwn(IP_SOURCES, source)) throw new Error('请选择有效的 IP 服务。');
  const url = new URL(IP_SOURCES[source].endpoint);
  if (ip !== '') {
    const address = normalizePublicIp(ip);
    if (source === 'ipapi') url.searchParams.set('q', address);
    else url.pathname += `/${encodeURIComponent(address)}`;
  }
  return url.href;
}

// Accept only fully qualified DNS names (including IDNs and common underscore labels),
// not an arbitrary URL, port, IP literal, or local hostname.
export function normalizeDnsName(input) {
  const text = String(input ?? '').trim().replace(/[。．｡]/g, '.');
  if (!text || text.length > 253 || !/^[\p{L}\p{M}\p{N}_.-]+$/u.test(text)) {
    throw new Error('请输入完整域名，例如 example.com，不含协议、路径或端口。');
  }
  let name;
  try { name = new URL(`https://${text}/`).hostname.toLowerCase(); }
  catch { throw new Error('域名格式无效，请检查输入。'); }
  const labels = name.replace(/\.$/, '').split('.');
  if (labels.length < 2 || labels.some(label => !/^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/.test(label))
    || labels.join('.').length > 253 || /^\d+$/.test(labels.at(-1))) {
    throw new Error('请输入有效的完整域名，例如 example.com。');
  }
  if (['local', 'localhost', 'internal', 'lan', 'home'].includes(labels.at(-1)) || labels.join('.').endsWith('.home.arpa') || labels.join('.') === 'home.arpa') {
    throw new Error('本地或内部域名不适用于公开 DNS 查询，请勿发送内部域名。');
  }
  return name;
}

export function buildDnsLookupUrl(name, type = 'A', source = 'google') {
  if (!DNS_TYPES.includes(type)) throw new Error('请选择支持的 DNS 记录类型。');
  if (!Object.hasOwn(DNS_SOURCES, source)) throw new Error('请选择有效的 DNS 服务。');
  const url = new URL(DNS_SOURCES[source].endpoint);
  url.searchParams.set('name', normalizeDnsName(name));
  url.searchParams.set('type', type);
  // Avoid forwarding even an approximate client subnet to authoritative nameservers.
  if (source === 'google') url.searchParams.set('edns_client_subnet', '0.0.0.0/0');
  return url.href;
}

function readableField(value) {
  return typeof value === 'string' && value.trim() ? value : '—';
}

function formatAsn(number, organization) {
  if (!/^\d+$/.test(String(number ?? ''))) return null;
  return `AS${number}${typeof organization === 'string' && organization.trim() ? ` ${organization.trim()}` : ''}`;
}

export function parseIpLookup(data, source = 'ipapi') {
  if (!data || typeof data !== 'object') throw new Error('IP 服务返回了无效结果。');
  if (data.is_bogon === true || data.reserved === true) throw new Error('该 IP 为非公网或保留地址，没有可查询的归属信息。');
  const ip = source === 'freeipapi' ? data.ipAddress : data.ip;
  if (data.error || typeof ip !== 'string') throw new Error('IP 服务未返回可用的查询结果，请稍后重试。');
  // 校验服务返回的地址，空值或非公网地址都不能作为成功结果。
  const normalizedIp = normalizePublicIp(ip);
  // 各服务的归属信息字段不同；仅展示所需数据，不把额外属性写入界面。
  if (source === 'freeipapi') {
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
  if (source === 'ipsb') {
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
  const location = data.location && typeof data.location === 'object' ? data.location : data;
  const company = typeof data.company === 'string' ? data.company : data.company?.name || data.company_name;
  const asn = typeof data.asn === 'string' ? data.asn : (data.asn?.asn ? `AS${data.asn.asn} ${data.asn.org || ''}`.trim() : data.asn_num ? `AS${data.asn_num} ${data.asn_org || ''}`.trim() : null);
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

// DNS 协议状态与 HTTP 状态独立：HTTP 成功仍可能返回 NXDOMAIN 或 SERVFAIL。
export function parseDnsLookup(data) {
  if (!data || typeof data !== 'object' || !Number.isInteger(data.Status)) throw new Error('DNS 服务返回了无效结果。');
  const status = data.Status;
  const records = Array.isArray(data.Answer) ? data.Answer.filter(record =>
    record && typeof record.name === 'string' && typeof record.data === 'string'
    && Number.isInteger(record.type) && Number.isInteger(record.TTL) && record.TTL >= 0
  ).map(record => ({ name: record.name, type: DNS_TYPE_NAMES[record.type] || `TYPE${record.type}`, ttl: record.TTL, value: record.data })) : [];
  const statuses = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' };
  return {
    status,
    statusName: statuses[status] || `RCODE ${status}`,
    records,
    authenticated: data.AD === true,
    truncated: data.TC === true
  };
}

// 单次请求不重试；超时和主动取消同样适用于响应体读取。
export async function fetchLookupJson(url, {
  signal,
  accept = 'application/json',
  timeoutMs = 12000,
  fetchImpl = globalThis.fetch
} = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    if (signal?.aborted) throw new Error('已取消查询。');
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: accept },
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: controller.signal
      });
    } catch {
      throw new Error('无法连接查询服务（网络不可达或跨域限制）。');
    }
    if (response.status === 429) throw new Error('查询服务已达到频率限制，请稍后再试。');
    if (!response.ok) throw new Error(`查询服务暂不可用（HTTP ${response.status}），请稍后重试。`);
    try { return await response.json(); }
    catch { throw new Error('查询服务返回了无法读取的结果，请稍后重试。'); }
  } catch (error) {
    if (timedOut) throw new Error('查询超时，请检查网络或稍后重试。');
    if (signal?.aborted) throw new Error('已取消查询。');
    throw error;
  } finally {
    // 成功、失败、取消都必须清理计时器，避免完成后再次触发中止。
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** 用户选择的服务固定在白名单内；自动模式最多依次尝试每个已展示服务一次。 */
export function lookupSourceKeys(sources, source = 'auto') {
  if (source === 'auto') return Object.keys(sources);
  if (!Object.hasOwn(sources, source)) throw new Error('请选择有效的查询服务。');
  return [source];
}

async function lookupFromSources(sources, keys, buildUrl, parseResult, options) {
  const { signal, fetchImpl, onAttempt, timeoutMs = keys.length > 1 ? 6500 : 12000 } = options;
  const errors = [];
  for (const [index, key] of keys.entries()) {
    if (signal?.aborted) throw new Error('已取消查询。');
    const provider = sources[key];
    onAttempt?.({ key, name: provider.name, index: index + 1, total: keys.length });
    try {
      const data = await fetchLookupJson(buildUrl(key), { signal, fetchImpl, timeoutMs, accept: provider.accept });
      if (signal?.aborted) throw new Error('已取消查询。');
      return { result: parseResult(data, key), source: key, provider: provider.name, attempts: index + 1 };
    } catch (error) {
      if (signal?.aborted) throw new Error('已取消查询。');
      errors.push(`${provider.name}：${error instanceof Error ? error.message : '查询失败。'}`);
    }
  }
  throw new Error(`${errors.join('；')} ${keys.length > 1 ? '所有已列出的服务均查询失败，请检查网络或稍后重试。' : '可尝试切换查询服务。'}`);
}

/** 仅接受单个公开 IP（空值表示当前出口），不会向目标地址直接发起请求。 */
export function lookupIp(ip = '', source = 'auto', options = {}) {
  const address = ip === '' ? '' : normalizePublicIp(ip);
  const keys = lookupSourceKeys(IP_SOURCES, source);
  return lookupFromSources(IP_SOURCES, keys, key => buildIpLookupUrl(address, key), (data, key) => {
    const result = parseIpLookup(data, key);
    if (address && result.ip !== address) throw new Error('IP 服务返回的地址与查询地址不一致。');
    return result;
  }, options);
}

/** NXDOMAIN/NOERROR（无记录也算）是完整应答；仅 SERVFAIL/REFUSED 在自动模式继续备用服务。 */
export function lookupDns(name, type = 'A', source = 'auto', options = {}) {
  const domain = normalizeDnsName(name);
  if (!DNS_TYPES.includes(type)) throw new Error('请选择支持的 DNS 记录类型。');
  const keys = lookupSourceKeys(DNS_SOURCES, source);
  return lookupFromSources(DNS_SOURCES, keys, key => buildDnsLookupUrl(domain, type, key), data => {
    const result = parseDnsLookup(data);
    if (source === 'auto' && [2, 5].includes(result.status)) throw new Error(`DNS 服务返回 ${result.statusName}（${result.status}）。`);
    return result;
  }, options);
}
