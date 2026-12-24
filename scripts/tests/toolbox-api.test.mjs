/** 验证接口请求参数、请求构造及响应处理。 */
import {
  test
} from "node:test";
import assert from "node:assert/strict";

import {
  API_METHODS,
  MAX_API_BODY_BYTES,
  MAX_API_ROWS,
  MAX_API_URL_LENGTH,
  apiMethodAllowsBody,
  buildApiRequest,
  sendApiRequest,
  formatApiResponse
} from "../../.vitepress/theme/toolbox/api/utils/api-request.ts";

const fixture = "https://example.com/api/items";

/**
 * 使用合法的固定地址构造默认 GET 请求，不触发网络调用。
 * @returns 可交给模拟发送器的请求配置。
 */
const defaultRequest = () => {
  return buildApiRequest({
    url: fixture
  });
};

/**
 * 构造与编辑表单一致的参数行，便于验证重复键、空值和错误定位。
 * @param key 查询参数名或请求头名称。
 * @param value 对应输入值。
 * @returns 未经过滤和编码的键值对。
 */
const row = (key, value) => {
  return {
    key,
    value
  };
};

test("HTTP(S) URL and ordered query rows preserve existing encoding and omit URL fragments", () => {
  const request = buildApiRequest({
    url: ` ${fixture}?q=hello%20world&tag=a#unused `,
    params: [
      row("tag", "b"),
      row("q", "中文 +"),
      row("", ""),
      row("empty", "")
    ]
  });

  assert.equal(request.url, `${fixture}?q=hello%20world&tag=a&tag=b&q=%E4%B8%AD%E6%96%87+%2B&empty=`);
  assert.equal(request.method, "GET");
  assert.equal(request.body, undefined);
});

test("URL validation rejects relative, non-HTTP, embedded credentials and mixed content before sending", () => {
  for (const url of [
    "",
    "/api/items",
    "//example.com/api/items",
    "http:",
    "https://",
    "file:///tmp/test",
    "data:text/plain,a",
    "https://user:pass@example.com/",
    "https://exa\nmple.com/"
  ]) {
    assert.throws(() => {
      return buildApiRequest({
        url
      });
    }, error => {
      return error.field === "url";
    }, url);
  }

  // 用同一个 HTTP 地址分别验证 HTTPS 页面拦截与 HTTP 页面放行。
  const external = new URL("/", fixture);

  external.protocol = "http:";
  assert.equal(external.protocol, "http:");
  assert.throws(() => {
    return buildApiRequest({
      url: external.href
    }, {
      pageProtocol: "https:"
    });
  }, /混合内容/);
  assert.equal(buildApiRequest({
    url: "http://localhost:3000/"
  }, {
    pageProtocol: "https:"
  }).url, "http://localhost:3000/");
  assert.equal(buildApiRequest({
    url: external.href
  }, {
    pageProtocol: "http:"
  }).url, external.href);
  assert.throws(() => {
    return buildApiRequest({
      url: fixture,
      method: "TRACE"
    });
  }, /请求方法/);

  for (const method of API_METHODS) {
    assert.equal(buildApiRequest({
      url: fixture,
      method
    }).method, method);
  }
});

test("query and header validation bounds input and rejects browser-managed or invalid headers", () => {
  assert.throws(() => {
    return buildApiRequest({
      url: fixture,
      params: [
        row("", "value")
      ]
    });
  }, error => {
    return error.field === "params";
  });
  assert.throws(() => {
    return buildApiRequest({
      url: fixture,
      params: [
        row("invalid", "\u{D800}")
      ]
    });
  }, /无效字符/);
  assert.throws(() => {
    return buildApiRequest({
      url: fixture,
      params: Array.from({
        length: MAX_API_ROWS + 1
      }, () => {
        return row("", "");
      })
    });
  }, /最多支持/);
  assert.throws(() => {
    return buildApiRequest({
      url: `${fixture}/${"a".repeat(MAX_API_URL_LENGTH)}`
    });
  }, /地址/);
  assert.throws(() => {
    return buildApiRequest({
      url: fixture,
      params: [
        row("q", "中".repeat(1000))
      ]
    });
  }, /生成的接口地址/);

  for (const header of [
    "Cookie",
    "Host",
    "Content-Length",
    "Sec-Fetch-Site",
    "Proxy-Authorization",
    "Origin",
    "User-Agent"
  ]) {
    assert.throws(() => {
      return buildApiRequest({
        url: fixture,
        headers: [
          row(header, "test")
        ]
      });
    }, /由浏览器管理/, header);
  }

  for (const header of [
    row("a:b", "value"),
    row("X-Test", "bad\r\nvalue"),
    row("", "value")
  ]) {
    assert.throws(() => {
      return buildApiRequest({
        url: fixture,
        headers: [
          header
        ]
      });
    }, error => {
      return error.field === "headers";
    });
  }

  const request = buildApiRequest({
    url: fixture,
    headers: [
      row("Accept", "application/json"),
      row("X-Example", "one"),
      row("x-example", "two")
    ]
  });

  assert.equal(request.headers.get("Accept"), "application/json");
  assert.equal(request.headers.get("X-Example"), "one, two");
});

test("body rules validate JSON/size, preserve raw content, and omit bodies for GET/HEAD", () => {
  for (const method of [
    "GET",
    "HEAD"
  ]) {
    assert.equal(apiMethodAllowsBody(method), false);
    const request = buildApiRequest({
      url: fixture,
      method,
      bodyFormat: "json",
      body: "invalid"
    });

    assert.equal(request.body, undefined);
    assert.equal(request.headers.has("content-type"), false);
  }

  const body = "{\"large\":123456789012345678901234567890,\"name\":\"示例\"}";

  const json = buildApiRequest({
    url: fixture,
    method: "POST",
    bodyFormat: "json",
    body
  });

  assert.equal(json.body, body);
  assert.match(json.headers.get("content-type"), /^application\/json/);
  const text = buildApiRequest({
    url: fixture,
    method: "PUT",
    bodyFormat: "text",
    body: "",
    headers: [
      row("Content-Type", "text/custom")
    ]
  });

  assert.equal(text.body, "");
  assert.equal(text.headers.get("content-type"), "text/custom");
  assert.throws(() => {
    return buildApiRequest({
      url: fixture,
      method: "POST",
      bodyFormat: "json",
      body: "not json"
    });
  }, error => {
    return error.field === "body";
  });
  assert.throws(() => {
    return buildApiRequest({
      url: fixture,
      method: "POST",
      bodyFormat: "text",
      body: "中".repeat(Math.ceil(MAX_API_BODY_BYTES / 3) + 1)
    });
  }, /256 KiB/);
});

test("sender makes exactly one credential-free request and retains HTTP error details", async () => {
  let called = 0;

  const request = buildApiRequest({
    url: fixture,
    method: "POST",
    bodyFormat: "json",
    body: "{\"name\":\"test\"}"
  });

  const body = "{\"message\":\"invalid data\"}";

  const result = await sendApiRequest(request, {
    fetchImpl: async (url, options) => {
      called++;
      assert.equal(url, fixture);
      assert.equal(options.method, "POST");
      assert.equal(options.body, request.body);
      assert.equal(options.credentials, "omit");
      assert.equal(options.mode, "cors");
      assert.equal(options.redirect, "error");
      assert.equal(options.referrerPolicy, "no-referrer");
      assert.equal(options.signal.aborted, false);

      return new Response(body, {
        status: 422,
        statusText: "Unprocessable Entity",
        headers: {
          "Content-Type": "application/json",
          "X-Test": "test"
        }
      });
    }
  });

  assert.equal(called, 1);
  assert.equal(result.status, 422);
  assert.equal(result.ok, false);
  assert.equal(result.body, body);
  assert.equal(result.byteLength, new TextEncoder().encode(body).length);
  assert.equal(result.truncated, false);
  assert.ok(result.headers.some(([
    key,
    value
  ]) => {
    return key === "x-test" && value === "test";
  }));
  assert.equal(typeof result.durationMs, "number");
});

test("response preview is bounded, preserves HTML as text, and skips binary bodies", async () => {
  const source = "<html><body>示例</body></html>";

  const text = await sendApiRequest(defaultRequest(), {
    fetchImpl: async () => {
      return new Response(source, {
        headers: {
          "Content-Type": "text/html"
        }
      });
    }
  });

  assert.equal(text.body, source);
  assert.equal(text.binary, false);
  assert.deepEqual(formatApiResponse(text), {
    text: source,
    formatted: false
  });
  const stream = new ReadableStream({

    /**
     * 分两块写入正文，使预览上限恰好位于第二个数据块内。
     * @param controller 模拟响应的字节流控制器。
     * @returns {void} 无返回值
     */
    start(controller) {
      controller.enqueue(Uint8Array.from([
        97,
        98
      ]));
      controller.enqueue(Uint8Array.from([
        99,
        100,
        101,
        102
      ]));
      controller.close();
    }
  });

  const partial = await sendApiRequest(defaultRequest(), {
    responseLimit: 4,
    fetchImpl: async () => {
      return new Response(stream, {
        headers: {
          "Content-Type": "text/plain"
        }
      });
    }
  });

  assert.equal(partial.body, "abcd");
  assert.equal(partial.byteLength, 4);
  assert.equal(partial.truncated, true);
  const exact = await sendApiRequest(defaultRequest(), {
    responseLimit: 4,
    fetchImpl: async () => {
      return new Response("abcd");
    }
  });

  assert.equal(exact.truncated, false);
  const binary = await sendApiRequest(defaultRequest(), {
    fetchImpl: async () => {
      return new Response(Uint8Array.from([
        1,
        2,
        3
      ]), {
        headers: {
          "Content-Type": "image/png",
          "Content-Length": "3"
        }
      });
    }
  });

  assert.equal(binary.binary, true);
  assert.equal(binary.body, "");
  assert.equal(binary.byteLength, 0);
  assert.equal(binary.contentLength, "3");
  const empty = await sendApiRequest(defaultRequest(), {
    fetchImpl: async () => {
      return new Response(null, {
        status: 204
      });
    }
  });

  assert.equal(empty.status, 204);
  assert.equal(empty.body, "");
  assert.equal(empty.byteLength, 0);
});

test("JSON formatting preserves number lexemes, ordering, escaping, duplicate keys and raw text", () => {
  const raw = "{\"num\":123456789012345678901234567890,\"2\":[],\"num\":-1e20,\"text\":\"a\\n b\\\"\", \"object\": { }}";

  const result = formatApiResponse({
    body: raw
  });

  assert.equal(result.formatted, true);
  assert.match(result.text, /123456789012345678901234567890/);
  assert.match(result.text, /"num": -1e20/);
  assert.match(result.text, /"text": "a\\n b\\""/);
  assert.equal(result.text.match(/"num"/g).length, 2);
  assert.deepEqual(JSON.parse(result.text), JSON.parse(raw));
  assert.deepEqual(formatApiResponse({
    body: "{\"x\":1}",
    truncated: true
  }), {
    text: "{\"x\":1}",
    formatted: false
  });
  assert.deepEqual(formatApiResponse({
    body: "{".repeat(120)
  }), {
    text: "{".repeat(120),
    formatted: false
  });
  const deep = `${"[".repeat(101)}0${"]".repeat(101)}`;

  assert.deepEqual(formatApiResponse({
    body: deep
  }), {
    text: deep,
    formatted: false
  });
});

test("timeouts and cancellation do not retry or send an already cancelled request", async () => {
  let calls = 0;

  /**
   * 模拟一直未返回响应的网络请求，只在收到中止通知时结束。
   * @param _url 模拟请求地址，不访问实际网络。
   * @param options 查询工具传入的请求参数。
   * @param options.signal 监测取消和超时的中止信号。
   * @returns 仅在中止时拒绝的请求任务。
   */
  const stalled = (_url, {
    signal
  }) => {
    calls++;

    return new Promise((_resolve, reject) => {
      return signal.addEventListener("abort", () => {
        return reject(new Error("abort"));
      }, {
        once: true
      });
    });
  };

  const request = defaultRequest();

  await assert.rejects(sendApiRequest(request, {
    timeoutMs: 10,
    fetchImpl: stalled
  }), /超时/);
  const abort = new AbortController();

  const pending = sendApiRequest(request, {
    signal: abort.signal,
    fetchImpl: stalled
  });

  abort.abort();
  await assert.rejects(pending, /取消/);
  await assert.rejects(sendApiRequest(request, {
    signal: abort.signal,
    fetchImpl: stalled
  }), /取消/);
  assert.equal(calls, 2);
  await assert.rejects(sendApiRequest(request, {
    fetchImpl: async () => {
      throw new TypeError("Failed to fetch");
    }
  }), /网络.*CORS/);
});

test("reading a stalled response body is covered by the same request timeout", async () => {
  let cancelled = false;

  const response = new Response(new ReadableStream({

    /**
     * 记录超时后读取器是否主动释放未结束的正文流。
     * @returns {void} 无返回值
     */
    cancel() {
      cancelled = true;
    }
  }), {
    headers: {
      "Content-Type": "text/plain"
    }
  });

  await assert.rejects(sendApiRequest(defaultRequest(), {
    timeoutMs: 10,
    fetchImpl: async () => {
      return response;
    }
  }), /超时/);
  assert.equal(cancelled, true);
});
