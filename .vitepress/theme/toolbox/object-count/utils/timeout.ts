/** 为图片处理和历史记录中可能丢失回调的浏览器操作设置等待上限。 */

/**
 * 按最先返回的结果结束等待。超时先拒绝，再清理底层操作，避免中止事件覆盖超时原因。
 * @param task 已启动的异步操作。
 * @param timeoutMs 最长等待时间，单位为毫秒。
 * @param message 超时后返回的错误说明。
 * @param onTimeout 仅超时时调用，用于中止事务或释放浏览器资源。
 * @returns 原操作的结果，超时或原操作失败时拒绝。迟到的回调不会改变结果。
 */
export async function withTimeout<T>(
    task: Promise<T>,
    timeoutMs: number,
    message: string,
    onTimeout?: () => void
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(message));

      try {
        onTimeout?.();
      } catch {

        // 浏览器可能已结束操作，清理失败也不能阻止页面恢复交互。
      }
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      task,
      timeout
    ]);
  } finally {
    clearTimeout(timer);
  }
}
