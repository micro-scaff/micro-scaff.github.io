/** 验证 URL 参数的解析、编辑与编码。 */
import {
  test
} from "node:test";
import assert from "node:assert/strict";

import {
  MAX_URL_LENGTH,
  MAX_URL_PARAMS,
  parseUrlQuery,
  buildUrlQuery
} from "../../.vitepress/theme/toolbox/utils/url-query.ts";

test("full URLs preserve their raw base, fragment, and ordered repeated parameters", () => {
  const input = "HTTPS://Example.COM:443/api/../list?q=%E4%B8%AD%E6%96%87+test&tag=a&tag=b&empty=&=value&flag#tab%20one";

  const parsed = parseUrlQuery(input);

  assert.deepEqual(parsed, {
    base: "HTTPS://Example.COM:443/api/../list",
    fragment: "tab%20one",
    hasFragment: true,
    hadQuery: true,
    queryOnly: false,
    prefixQuery: true,
    params: [
      {
        key: "q",
        value: "中文 test"
      },
      {
        key: "tag",
        value: "a"
      },
      {
        key: "tag",
        value: "b"
      },
      {
        key: "empty",
        value: ""
      },
      {
        key: "",
        value: "value"
      },
      {
        key: "flag",
        value: ""
      }
    ]
  });
  assert.equal(
      buildUrlQuery(parsed),
      "HTTPS://Example.COM:443/api/../list?q=%E4%B8%AD%E6%96%87+test&tag=a&tag=b&empty=&=value&flag=#tab%20one"
  );
});

test("relative and protocol-relative URLs are kept without injecting a host", () => {
  for (const input of [
    "/search?page=2#result",
    "../api/items?sort=desc",
    "api/items=active?query=value",
    "//example.com:8080/api?mode=dev",
    "./index.html#on",
    "/root"
  ]) {
    const parsed = parseUrlQuery(input);

    assert.equal(parsed.queryOnly, false, input);
    assert.equal(buildUrlQuery(parsed), input);
  }
});

test("bare and ?-prefixed queries retain their prefix and correctly decode reserved characters", () => {
  const bare = parseUrlQuery("a=1&a=2&empty=&=x&query=a%2Bb+%26%3D");

  assert.equal(bare.queryOnly, true);
  assert.equal(bare.prefixQuery, false);
  assert.equal(bare.base, "");
  assert.equal(bare.params.at(-1).value, "a+b &=");
  assert.equal(buildUrlQuery(bare), "a=1&a=2&empty=&=x&query=a%2Bb+%26%3D");

  const prefixed = parseUrlQuery("?returnTo=%2Flist%3Fpage%3D1#hash");

  assert.equal(prefixed.queryOnly, true);
  assert.equal(prefixed.prefixQuery, true);
  assert.equal(prefixed.params[0].value, "/list?page=1");
  assert.equal(buildUrlQuery(prefixed), "?returnTo=%2Flist%3Fpage%3D1#hash");
  assert.equal(parseUrlQuery("returnTo=/list?page=1").params[0].value, "/list?page=1");
  assert.equal(buildUrlQuery({
    ...bare,
    base: "/api"
  }), "/api?a=1&a=2&empty=&=x&query=a%2Bb+%26%3D");
});

test("empty input and explicit empty query/fragment markers survive rebuilding", () => {
  for (const input of [
    "",
    "?",
    "#",
    "?#",
    "/path?",
    "/path#",
    "/path?#",
    "#a#b",
    "https://example.com/"
  ]) {
    assert.equal(buildUrlQuery(parseUrlQuery(input)), input);
  }

  assert.deepEqual(parseUrlQuery("?&&=&x&&").params, [
    {
      key: "",
      value: ""
    },
    {
      key: "x",
      value: ""
    }
  ]);
  assert.equal(buildUrlQuery({
    ...parseUrlQuery("/path"),
    fragment: "%E4%B8%AD"
  }), "/path#%E4%B8%AD");
  assert.equal(
      buildUrlQuery({
        ...parseUrlQuery("/path"),
        params: [
          {
            key: "term",
            value: "中文 😀"
          }
        ]
      }),
      "/path?term=%E4%B8%AD%E6%96%87+%F0%9F%98%80"
  );
});

test("invalid query encoding and unsupported schemes produce explicit errors", () => {
  for (const input of [
    "?a=%",
    "?%GG=1",
    "?a=%C0%AF",
    "?a=%FF",
    "?a=%ED%A0%80",
    "?a=\u{D800}"
  ]) {
    assert.throws(() => {
      return parseUrlQuery(input);
    }, /无效的百分号编码或 UTF-8/);
  }

  for (const input of [
    "javascript:alert(1)",
    " data:text/plain,hello",
    "file:///hello",
    "http:/broken"
  ]) {
    assert.throws(() => {
      return parseUrlQuery(input);
    }, /仅支持/);
  }

  assert.throws(() => {
    return parseUrlQuery("https://?query=1");
  }, /有效的 HTTP/);
  assert.throws(() => {
    return buildUrlQuery({
      base: "/path?already=1"
    });
  }, /不能包含/);
  assert.throws(() => {
    return buildUrlQuery({
      base: "data:text/plain,hi"
    });
  }, /仅支持/);
  assert.throws(() => {
    return buildUrlQuery({
      params: [
        {
          key: "\u{D800}",
          value: "test"
        }
      ]
    });
  }, /无效的 Unicode/);
});

test("input size, parameter count and generated size are limited without truncation", () => {
  assert.throws(() => {
    return parseUrlQuery("a".repeat(MAX_URL_LENGTH + 1));
  }, /不能超过/);
  const params = Array.from({
    length: MAX_URL_PARAMS
  }, (_value, i) => {
    return {
      key: "k",
      value: String(i)
    };
  });

  assert.equal(parseUrlQuery(buildUrlQuery({
    params
  })).params.length, MAX_URL_PARAMS);
  assert.throws(() => {
    return parseUrlQuery(`${"k=1&".repeat(MAX_URL_PARAMS)}k=1`);
  }, /最多支持/);
  assert.throws(() => {
    return buildUrlQuery({
      params: [
        ...params,
        {
          key: "k",
          value: ""
        }
      ]
    });
  }, /最多支持/);
  assert.throws(() => {
    return buildUrlQuery({
      params: [
        {
          key: "a",
          value: "中".repeat(MAX_URL_LENGTH / 4)
        }
      ]
    });
  }, /生成结果不能超过/);
});

test("edited keys and values round trip according to form-query semantics", () => {
  const parsed = parseUrlQuery("/search?tag=old&tag=new#raw+fragment");

  parsed.params[0].value = "第一个 & = # +";
  parsed.params.push({
    key: "",
    value: "😀"
  }, {
    key: "a+b",
    value: ""
  });
  const result = buildUrlQuery(parsed);

  assert.deepEqual(parseUrlQuery(result), parsed);
});
