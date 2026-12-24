/** 控制搜索命中高亮的可见时长，下一次跳转会重置上次的倒计时。 */
const DURATION = 3000;

/**
 * 创建独立的定时器，确保每次搜索只有一个清理任务。
 * @param clear 取消或到期时执行的高亮清理回调。
 * @returns 可重置时长和立即取消的控制器。
 */
export function createHighlightExpiry(clear: () => void): {
  reset: (duration?: number) => void;
  cancel: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | undefined;

  return {

    /**
     * 取消旧任务并根据剩余时间重新计时。
     * @param duration 延迟毫秒数，默认三秒，负值按零处理。
     * @returns {void} 无返回值
     */
    reset(duration = DURATION): void {
      if (timer !== undefined) {
        clearTimeout(timer);
      }

      timer = setTimeout(() => {
        timer = undefined;
        clear();
      }, Math.max(0, duration));
    },

    /**
     * 取消计时并立即清理页面上的搜索标记。
     * @returns {void} 无返回值
     */
    cancel(): void {
      if (timer !== undefined) {
        clearTimeout(timer);
      }

      timer = undefined;
      clear();
    }
  };
}
