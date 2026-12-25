/** 把打包器生成的识别脚本接到单次任务，独立释放线程、消息端口和兼容画布。 */
import AppearanceWorker from "../workers/object-count-worker.ts?worker&inline";
import modelScript from "../workers/model-worker.ts?worker&url";
import type {
  IConnection,
  TEngine
} from "./recognition.ts";

/** 只在新建的同源空白页中临时交接专用端口，不监听来自页面或其他窗口的消息。 */
type TModelWindow = Window & { countPort?: MessagePort };

/**
 * 部分手机只有页面画布支持 WebGL。用独立文档运行同一份模型脚本，让 SDK 的全局对象和请求限制留在该文档内。
 * @returns 仅可与模型脚本通信的端口及对应的释放方法。
 */
function connectFrame(): IConnection {
  const channel = new MessageChannel();

  const frame = document.createElement("iframe");

  frame.hidden = true;
  frame.title = "本机图片识别";
  frame.setAttribute("aria-hidden", "true");

  /**
   * 删除文档会一并释放其模型实例和 WebGL 上下文。
   * @returns {void} 无返回值。
   */
  const close = (): void => {
    channel.port1.close();
    channel.port2.close();
    frame.remove();
  };

  try {
    document.body.append(frame);
    const host: TModelWindow | null = frame.contentWindow;

    if (!host) {
      throw new Error("无法创建识别环境。");
    }

    host.countPort = channel.port2;
    const script = host.document.createElement("script");

    if (import.meta.env.DEV) {
      script.type = "module";
    }

    script.addEventListener("error", () => {
      channel.port2.postMessage({
        stage: "unavailable"
      });
    });
    script.src = modelScript;
    host.document.body.append(script);

    return {
      port: channel.port1,
      close
    };
  } catch (error) {
    close();

    throw error;
  }
}

/**
 * Vite 开发时使用模块脚本，生产时输出经典线程，旧版 WebView 不必支持模块 Worker。
 * @param engine 轮廓线程、模型线程或模型兼容画布。
 * @returns 识别通信端口和对应的销毁方法。
 */
export function connect(engine: TEngine): IConnection {
  if (engine === "frame") {
    return connectFrame();
  }

  const worker = engine === "appearance" ? new AppearanceWorker() : new Worker(modelScript, import.meta.env.DEV ? {
    type: "module"
  } : undefined);

  return {
    port: worker,
    close: () => {
      worker.terminate();
    }
  };
}

export type { TModelWindow };
