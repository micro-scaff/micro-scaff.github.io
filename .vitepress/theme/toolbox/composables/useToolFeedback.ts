/** 为同一个工具箱内的工作区提供操作提示与剪贴板反馈，避免页面实例之间共享状态。 */
import {
  inject,
  provide,
  ref
} from "vue";
import type {
  InjectionKey,
  Ref
} from "vue";

interface INotice {
  kind: "success" | "error";
  text: string;
}

/** 面板读取提示状态，工作区通过统一方法更新提示。 */
interface IToolFeedback {
  notice: Ref<INotice | null>;
  clipboardNotice: Ref<INotice | null>;
  show: (kind: INotice["kind"], text: string) => void;
  fail: (error: unknown) => void;
  resetFeedback: () => void;
  copyText: (value: string) => Promise<void>;
}

const feedbackKey: InjectionKey<IToolFeedback> = Symbol("tool-feedback");

/**
 * 创建工具箱本次挂载使用的反馈状态，工具切换时由外层统一清除。
 * @returns 面板要展示的两条提示及更新方法。
 */
export function provideToolFeedback(): IToolFeedback {
  const notice = ref<INotice | null>(null);

  const clipboardNotice = ref<INotice | null>(null);

  /**
   * 更新当前操作提示。
   * @param kind 成功或失败状态。
   * @param text 对用户显示的结果。
   * @returns {void} 无返回值
   */
  function show(kind: INotice["kind"], text: string): void {
    notice.value = {
      kind,
      text
    };
  }

  /**
   * 展示转换异常，无法读取异常信息时显示统一提示。
   * @param error 工具捕获的异常。
   * @returns {void} 无返回值
   */
  function fail(error: unknown): void {
    show("error", error instanceof Error ? error.message : "操作失败，请检查输入。");
  }

  /**
   * 重置操作和复制提示，保留工作区内的输入。
   * @returns {void} 无返回值
   */
  function resetFeedback(): void {
    notice.value = null;
    clipboardNotice.value = null;
  }

  /**
   * 复制结果，提示是否需要手动复制，不覆盖转换状态。
   * @param value 要写入剪贴板的文本。
   * @returns 复制结束并更新提示后完成。
   */
  async function copyText(value: string): Promise<void> {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("剪贴板不可用");
      }

      await navigator.clipboard.writeText(value);
      clipboardNotice.value = {
        kind: "success",
        text: "已复制到剪贴板。"
      };
    } catch {
      clipboardNotice.value = {
        kind: "error",
        text: "无法访问剪贴板，请选中结果后手动复制。"
      };
    }
  }

  const feedback = {
    notice,
    clipboardNotice,
    show,
    fail,
    resetFeedback,
    copyText
  };

  provide(feedbackKey, feedback);

  return feedback;
}

/**
 * 获取当前工作区所属工具箱的反馈方法。
 * @returns 最近一层工具箱提供的提示与复制状态。
 */
export function useToolFeedback(): IToolFeedback {
  const feedback = inject(feedbackKey);

  if (!feedback) {
    throw new Error("请在开发者工具箱中使用该工作区。");
  }

  return feedback;
}
