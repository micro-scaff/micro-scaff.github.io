import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePublicIp, normalizeDnsName, buildIpLookupUrl, buildDnsLookupUrl,
  parseIpLookup, parseDnsLookup, fetchLookupJson
} from '../../.vitepress/theme/toolbox/network-lookup.mjs';

test('IP lookup supports one public IPv4 or IPv6 address or the current address', () => {
  assert.equal(normalizePublicIp(' 8.8.8.8 '), '8.8.8.8');
  assert.equal(normalizePublicIp('2606:4700:0000:0000:0000:0000:0000:1111'), '2606:4700::1111');
  assert.equal(buildIpLookupUrl(), 'https://api.ipapi.is/');
  const url = new URL(buildIpLookupUrl('2606:4700::1111'));
  assert.equal(url.origin, 'https://api.ipapi.is');
  assert.deepEqual([...url.searchParams], [['q', '2606:4700::1111']]);
});

test('malformed, private, reserved and multiple IP inputs fail before network requests', () => {
  for (const ip of ['8.8.8.8,1.1.1.1', '8.8.8.8/24', 'https://8.8.8.8', '001.2.3.4', '8.8.8.256', '1.2', '2001:::1', 'fe80::1%en0', '127.0.0.1', '10.0.0.1', '192.168.1.1', '172.20.0.1', '100.64.0.1', '224.0.0.1', '2001:db8::1', '::1', '::ffff:192.168.1.1', 'fd00::1']) {
    assert.throws(() => buildIpLookupUrl(ip), /IP/, ip);
  }
});

test('DNS lookup safely constructs one domain and one record query with a known provider', () => {
  assert.equal(normalizeDnsName('Example.COM.'), 'example.com.');
  assert.equal(normalizeDnsName('_dmarc.example.com'), '_dmarc.example.com');
  assert.equal(normalizeDnsName('例子。测试'), 'xn--fsqu00a.xn--0zwm56d');
  const google = new URL(buildDnsLookupUrl('example.com', 'MX', 'google'));
  assert.equal(google.origin, 'https://dns.google');
  assert.deepEqual([...google.searchParams], [['name', 'example.com'], ['type', 'MX'], ['edns_client_subnet', '0.0.0.0/0']]);
  const cloudflare = new URL(buildDnsLookupUrl('example.com', 'TXT', 'cloudflare'));
  assert.equal(cloudflare.origin, 'https://cloudflare-dns.com');
  assert.deepEqual([...cloudflare.searchParams], [['name', 'example.com'], ['type', 'TXT']]);
  assert.throws(() => buildDnsLookupUrl('example.com', 'ANY'), /记录类型/);
  assert.throws(() => buildDnsLookupUrl('example.com', 'A', 'invalid'), /DNS 服务/);
});

test('invalid DNS input and obvious internal names are not sent to public resolvers', () => {
  for (const name of ['https://example.com', 'example.com:80', 'example.com/path', 'example.com?name=other', 'a.example,b.example', 'x..example.com', '8.8.8.8', 'localhost', 'server.local', 'router.home.arpa', 'example.internal', '-a.example.com', 'a'.repeat(64) + '.example.com']) {
    assert.throws(() => buildDnsLookupUrl(name), /域名/, name);
  }
});

test('IP result excludes unrelated provider fields and handles missing geolocation', () => {
  assert.deepEqual(parseIpLookup({
    ip: '8.8.8.8', is_bogon: false, company: 'Google LLC', asn: 'AS15169 Google LLC',
    country: 'United States', region: null, city: 'Example', timezone: null
  }), { ip: '8.8.8.8', company: 'Google LLC', asn: 'AS15169 Google LLC', country: 'United States', region: '—', city: 'Example', timezone: '—' });
  assert.throws(() => parseIpLookup({ error: 'rate limit' }), /未返回/);
  assert.throws(() => parseIpLookup({ ip: '127.0.0.1', is_bogon: true }), /非公网/);
  assert.throws(() => parseIpLookup(null), /无效结果/);
});

test('DNS result preserves CNAME and answer data, status, TTL and DNSSEC information', () => {
  const result = parseDnsLookup({ Status: 0, AD: true, TC: true, Answer: [
    { name: 'example.com.', type: 5, TTL: 300, data: 'example.net.' },
    { name: 'example.net.', type: 16, TTL: 60, data: '"v=test"' }
  ] });
  assert.deepEqual(result, {
    status: 0, statusName: 'NOERROR', authenticated: true, truncated: true,
    records: [
      { name: 'example.com.', type: 'CNAME', ttl: 300, value: 'example.net.' },
      { name: 'example.net.', type: 'TXT', ttl: 60, value: '"v=test"' }
    ]
  });
  assert.equal(parseDnsLookup({ Status: 3 }).statusName, 'NXDOMAIN');
  assert.equal(parseDnsLookup({ Status: 2 }).statusName, 'SERVFAIL');
  assert.deepEqual(parseDnsLookup({ Status: 0 }).records, []);
  assert.throws(() => parseDnsLookup({ error: true }), /无效结果/);
});

test('queries omit credentials and referrers and support service-specific Accept headers', async () => {
  let called = 0;
  const url = buildDnsLookupUrl('example.com', 'A', 'cloudflare');
  const response = await fetchLookupJson(url, {
    accept: 'application/dns-json',
    fetchImpl: async (actualUrl, options) => {
      called++;
      assert.equal(actualUrl, url);
      assert.equal(options.method, 'GET');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.equal(options.headers.Accept, 'application/dns-json');
      assert.equal(options.signal.aborted, false);
      return { ok: true, json: async () => ({ Status: 0 }) };
    }
  });
  assert.equal(called, 1);
  assert.deepEqual(response, { Status: 0 });
});

test('rate limit, HTTP and malformed response failures surface meaningful messages without retrying', async () => {
  let calls = 0;
  const mock = status => async () => { calls++; return { ok: false, status }; };
  const url = buildIpLookupUrl('8.8.8.8');
  await assert.rejects(fetchLookupJson(url, { fetchImpl: mock(429) }), /频率限制/);
  await assert.rejects(fetchLookupJson(url, { fetchImpl: mock(503) }), /HTTP 503/);
  assert.equal(calls, 2);
  await assert.rejects(fetchLookupJson(url, { fetchImpl: async () => { throw new Error('network'); } }), /无法连接/);
  await assert.rejects(fetchLookupJson(url, { fetchImpl: async () => ({ ok: true, json: async () => { throw new Error('invalid json'); } }) }), /无法读取/);
});

test('timeout and cancellation abort the request and do not retry', async () => {
  let calls = 0;
  const url = buildIpLookupUrl();
  const stalled = (_url, { signal }) => {
    calls++;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  };
  await assert.rejects(fetchLookupJson(url, { fetchImpl: stalled, timeoutMs: 5 }), /超时/);
  const abort = new AbortController();
  const pending = fetchLookupJson(url, { fetchImpl: stalled, signal: abort.signal });
  abort.abort();
  await assert.rejects(pending, /取消/);
  await assert.rejects(fetchLookupJson(url, { fetchImpl: stalled, signal: abort.signal }), /取消/);
  assert.equal(calls, 2);
});
