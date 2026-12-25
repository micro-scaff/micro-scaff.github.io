/** 用可控时钟和独立消息端口复现手机内核的静默失败，验证降级、超时与取消后的资源释放。 */
import assert from "node:assert/strict";
import {
  getEventListeners
} from "node:events";
import {
  test
} from "node:test";
import {
  setImmediate as nextTurn
} from "node:timers/promises";

import {
  MODEL_SIZE,
  summarizeBoxes
} from "../../.vitepress/theme/toolbox/object-count/utils/object-count.ts";
import {
  decodePhoto
} from "../../.vitepress/theme/toolbox/object-count/utils/image-input.ts";
import {
  recognize,
  supportsModel
} from "../../.vitepress/theme/toolbox/object-count/utils/recognition.ts";

const empty = summarizeBoxes([]);

const ready = {
  stage: "ready"
};

/**
 * 每次读取返回独立缓冲区。轮廓图有两个黑色方块，可在不加载任何模型时验证真实算法。
 * @param width 临时画布宽度，单位为像素。
 * @param height 临时画布高度，单位为像素。
 * @returns 模拟二维画布读取的像素。
 */
function readPhoto(width, height) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);

  for (let row = 20; row < 40; row++) {
    for (let col = 20; col < 40; col++) {
      const start = (row * width + col) * 4;

      data.fill(0, start, start + 3);
      data.fill(0, start + 160, start + 163);
    }
  }

  return {
    data,
    width,
    height
  };
}

/**
 * 仅替换本测试进程中的指定接口，完成后恢复原属性或移除临时属性。
 * @param context 当前测试上下文。
 * @param name 需要模拟的内核全局接口。
 * @param value 当前场景下的实现。
 * @returns {void} 无返回值。
 */
function mockApi(context, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);

  Object.defineProperty(globalThis, name, {
    configurable: true,
    value
  });
  context.after(() => {
    if (original) {
      Object.defineProperty(globalThis, name, original);
    } else {
      Reflect.deleteProperty(globalThis, name);
    }
  });
}

/**
 * 模拟仅支持 load/error 事件的旧版图片元素，不提供 decode()。
 * @param context 当前测试上下文。
 * @returns 可主动派发图片事件的实例与临时地址回收记录。
 */
function createPhoto(context) {
  const image = Object.assign(new EventTarget(), {
    naturalWidth: 120,
    naturalHeight: 80,
    removeAttribute: context.mock.fn()
  });

  mockApi(context, "Image", class {
    constructor() {
      return image;
    }
  });
  context.mock.method(URL, "createObjectURL", () => {
    return "blob:photo";
  });
  const revoke = context.mock.method(URL, "revokeObjectURL");

  context.after(() => {
    assert.equal(revoke.mock.callCount(), 1);
    assert.equal(getEventListeners(image, "load").length, 0);
    assert.equal(getEventListeners(image, "error").length, 0);
  });

  return image;
}

test("未实现图片 decode() 的浏览器通过 load 事件完成加载", async context => {
  const image = createPhoto(context);

  const result = decodePhoto(new Blob());

  image.dispatchEvent(new Event("load"));
  assert.equal(await result, image);
  assert.equal(image.removeAttribute.mock.callCount(), 0);
});

test("内置浏览器拒绝 Blob 地址时使用文件读取器，解码再次失败不会无限重试", async context => {
  const image = createPhoto(context);

  const reader = Object.assign(new EventTarget(), {
    readAsDataURL: context.mock.fn(),
    result: "data:image/jpeg;base64,AA==",
    readyState: 2
  });

  mockApi(context, "FileReader", class {
    constructor() {
      return reader;
    }
  });
  const result = decodePhoto(new Blob());

  image.dispatchEvent(new Event("error"));
  reader.dispatchEvent(new Event("load"));
  assert.equal(image.src, reader.result);
  image.dispatchEvent(new Event("error"));
  await assert.rejects(result, /解码/);
  assert.equal(reader.readAsDataURL.mock.callCount(), 1);
  assert.equal(image.removeAttribute.mock.callCount(), 1);
});

test("照片读取无回调时能够退出，迟到的加载事件不会重启计数", async context => {
  context.mock.timers.enable({
    apis: [
      "setTimeout"
    ]
  });
  const image = createPhoto(context);

  const result = decodePhoto(new Blob());

  context.mock.timers.tick(15_000);
  await assert.rejects(result, /读取照片超时/);
  image.dispatchEvent(new Event("load"));
  assert.equal(image.removeAttribute.mock.callCount(), 1);
});

test("换图可立即中止旧照片读取，移除取消监听和旧图引用", async context => {
  const image = createPhoto(context);

  const controller = new AbortController();

  const result = decodePhoto(new Blob(), controller.signal);

  controller.abort();
  await assert.rejects(result);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  assert.equal(image.removeAttribute.mock.callCount(), 1);
});

/**
 * 由用例决定各线程何时返回消息，检查每条成功、失败或取消路径均释放资源。
 * @param context 用于模拟时间和检查调用次数的测试上下文。
 * @param blocked 不允许创建的线程名称，模拟构造器直接抛错。
 * @returns 识别任务、取消控制器、进度记录和按执行方式区分的端口。
 */
function start(context, blocked) {
  context.mock.timers.enable({
    apis: [
      "setTimeout"
    ]
  });
  mockApi(context, "document", {
    createElement: () => {
      return {
        getContext: () => {
          return {
            fillRect: context.mock.fn(),
            drawImage: context.mock.fn(),
            getImageData: (x, y, width, height) => {
              return readPhoto(width, height);
            }
          };
        }
      };
    }
  });

  // 默认冻结计算用时，避免主机负载影响分步执行。让出主线程的行为由单独用例控制。
  const now = context.mock.method(performance, "now", () => {
    return 0;
  });

  const controller = new AbortController();

  const progress = [];

  const ports = {};

  const result = recognize({
    signal: controller.signal,
    modelAssetPath: "/models/local.tflite",
    canvas: {
      width: 120,
      height: 80
    },
    progress: text => {
      progress.push(text);
    },
    connect: engine => {
      if (engine === blocked) {
        throw new Error("内核禁止创建工作线程");
      }

      const options = engine === "frame" ? {
        start: context.mock.fn()
      } : {
        onerror: null
      };

      const port = Object.assign(new EventTarget(), {
        ...options,
        postMessage: context.mock.fn(),
        close: context.mock.fn(),
        send: data => {
          port.dispatchEvent(new MessageEvent("message", {
            data
          }));
        }
      });

      ports[engine] = port;

      return {
        port,
        close: port.close
      };
    }
  });

  context.after(() => {
    assert.equal(getEventListeners(controller.signal, "abort").length, 0);

    for (const port of Object.values(ports)) {
      assert.equal(port.close.mock.callCount(), 1);
      assert.equal(getEventListeners(port, "message").length, 0);
      assert.equal(getEventListeners(port, "messageerror").length, 0);
      assert.equal(getEventListeners(port, "error").length, 0);
    }
  });

  return {
    controller,
    now,
    progress,
    ports,
    result
  };
}

/**
 * 轮廓线程发生故障后，应使用同一张图片在主页面继续处理，并避免加载模型。
 * @param task 正在执行的识别任务。
 * @returns 回退任务完成且数量、分组和执行路径验证通过后结束。
 */
async function checkLocal(task) {
  const result = await task.result;

  assert.equal(result.boxes.length, 2);
  assert.equal(result.groups.length, 1);
  assert.equal(task.ports.model, undefined);
  assert.ok(task.progress.some(text => {
    return text.includes("分步");
  }));
}

/**
 * 模拟轮廓过于复杂，等待控制器释放首条通道并进入通用模型阶段。
 * @param context 当前测试上下文。
 * @returns 尚未收到模型就绪事件的任务。
 */
async function startModel(context) {
  const task = start(context);

  task.ports.appearance.send(ready);
  task.ports.appearance.send({
    result: null
  });
  await nextTurn();
  assert.equal(task.ports.appearance.close.mock.callCount(), 1);
  assert.ok(task.ports.model);

  return task;
}

test("轮廓线程启动后无消息，短等待后在页面分步算出真实数量", async context => {
  const task = start(context);

  context.mock.timers.tick(2500);
  await checkLocal(task);
});

test("转移像素后线程失去响应，重新读取预览并忽略旧线程迟到的结果", async context => {
  const task = start(context);

  const port = task.ports.appearance;

  port.postMessage.mock.mockImplementation((data, transfer) => {
    structuredClone(data, {
      transfer
    });
  });
  port.send(ready);
  assert.equal(port.postMessage.mock.calls[0].arguments[0].pixels.data.byteLength, 0);
  context.mock.timers.tick(8000);
  await nextTurn();
  port.send({
    result: empty
  });
  await checkLocal(task);
});

test("禁止创建线程且没有 WebAssembly 时依旧能完成本机计数", async context => {
  mockApi(context, "WebAssembly", undefined);
  await checkLocal(start(context, "appearance"));
});

test("分步分析在时间片之间响应用户取消", async context => {
  const task = start(context, "appearance");

  task.now.mock.mockImplementationOnce(() => {
    return 0;
  });
  task.now.mock.mockImplementation(() => {
    return 20;
  });
  await nextTurn();
  task.controller.abort();
  context.mock.timers.tick(1);
  await assert.rejects(task.result, /取消/);
  assert.deepEqual(task.ports, {});
});

test("本机分步处理耗时过长时提示裁剪，不把未完成的数据交给模型", async context => {
  const task = start(context, "appearance");

  task.now.mock.mockImplementationOnce(() => {
    return 0;
  });
  task.now.mock.mockImplementation(() => {
    return 20_001;
  });
  await assert.rejects(task.result, /裁剪/);
  assert.deepEqual(task.ports, {});
});

for (const event of [
  "error",
  "messageerror"
]) {
  test(`轮廓线程触发 ${event} 时自动转到页面，无需手动重试`, async context => {
    const task = start(context);

    task.ports.appearance.dispatchEvent(new Event(event));
    await checkLocal(task);
  });
}

test("内核拒绝转移缓冲区时改用普通复制，明确的零个结果不启动模型", async context => {
  const task = start(context);

  const port = task.ports.appearance;

  port.postMessage.mock.mockImplementationOnce(() => {
    throw new DOMException("转移失败", "DataCloneError");
  });
  port.send(ready);
  assert.equal(port.postMessage.mock.callCount(), 2);
  assert.equal(port.postMessage.mock.calls[1].arguments.length, 1);
  port.send({
    result: empty
  });
  assert.deepEqual(await task.result, empty);
  assert.equal(task.ports.model, undefined);
});

test("明确的算法上限错误不回退，不将失败保存为零个", async context => {
  const task = start(context);

  task.ports.appearance.send(ready);
  task.ports.appearance.send({
    error: "候选超过 500 个"
  });
  await assert.rejects(task.result, /500/);
  assert.equal(task.ports.model, undefined);
});

test("缺少 WebAssembly 时只在确需模型时提示，跳过全部模型资源", async context => {
  mockApi(context, "WebAssembly", undefined);
  assert.equal(supportsModel(), false);
  const task = start(context);

  task.ports.appearance.send(ready);
  task.ports.appearance.send({
    result: null
  });
  await assert.rejects(task.result, /浏览器/);
  assert.equal(task.ports.model, undefined);
  assert.equal(task.ports.frame, undefined);
});

test("仅支持基础 WebAssembly 的内核不能加载依赖 SIMD 的模型", context => {
  context.mock.method(WebAssembly, "validate", () => {
    return false;
  });
  assert.equal(supportsModel(), false);
});

test("模型线程缺少离屏画布时在兼容文档运行，进度更新后推理成功", async context => {
  const task = await startModel(context);

  task.ports.model.send({
    stage: "unavailable"
  });
  await nextTurn();
  const port = task.ports.frame;

  assert.equal(port.start.mock.callCount(), 1);
  port.send(ready);
  const [
    input
  ] = port.postMessage.mock.calls[0].arguments;

  assert.equal(input.pixels.width, MODEL_SIZE);
  assert.equal(input.pixels.height, MODEL_SIZE);
  context.mock.timers.tick(16_000);
  port.send({
    stage: "loading",
    bytes: 3 * 1024 * 1024
  });
  assert.match(task.progress.at(-1), /3\.0 MB/);
  context.mock.timers.tick(16_000);
  port.send({
    stage: "inference"
  });
  assert.match(task.progress.at(-1), /本机识别/);
  port.send({
    result: empty
  });
  assert.deepEqual(await task.result, empty);
});

test("模型线程和兼容文档均无法就绪时及时结束，释放两个端口", async context => {
  const task = await startModel(context);

  context.mock.timers.tick(7000);
  await nextTurn();
  assert.ok(task.ports.frame);
  context.mock.timers.tick(7000);
  await assert.rejects(task.result, /浏览器/);
});

test("模型下载中断时按无进展时间结束，不再次启动兼容文档下载", async context => {
  const task = await startModel(context);

  task.ports.model.send(ready);
  context.mock.timers.tick(18_000);
  await assert.rejects(task.result, /加载中断/);
  assert.equal(task.ports.frame, undefined);
});

test("持续收到少量数据也不能超过总下载时限", async context => {
  const task = await startModel(context);

  task.ports.model.send(ready);

  for (let step = 1; step <= 4; step++) {
    context.mock.timers.tick(16_000);
    task.ports.model.send({
      stage: "loading",
      bytes: step * 128 * 1024
    });
  }

  context.mock.timers.tick(11_000);
  await assert.rejects(task.result, /加载中断/);
});

test("模型推理无响应时单独提示，不重复加载", async context => {
  const task = await startModel(context);

  task.ports.model.send(ready);
  task.ports.model.send({
    stage: "inference"
  });
  context.mock.timers.tick(15_000);
  await assert.rejects(task.result, /推理/);
  assert.equal(task.ports.frame, undefined);
});

test("取消后到达的进度、结果和异常不再改变页面状态或触发降级", async context => {
  const task = await startModel(context);

  const port = task.ports.model;

  port.send(ready);
  const messages = [
    ...task.progress
  ];

  task.controller.abort();
  port.send({
    stage: "inference"
  });
  await assert.rejects(task.result, /取消/);
  port.send({
    result: empty
  });
  port.dispatchEvent(new Event("messageerror"));
  context.mock.timers.tick(90_000);
  assert.deepEqual(task.progress, messages);
  assert.equal(task.ports.frame, undefined);
});
