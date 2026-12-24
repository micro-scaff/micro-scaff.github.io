/**
 * Mermaid 的初始化配置由页面内所有图表共享。队列必须留在组件实例之外，
 * 避免并行渲染时主题配置互相覆盖，或不同实例使用同一 SVG 元素 ID。
 */
const queue = {
  sequence: 0,
  pending: Promise.resolve()
};

/**
 * 依次执行图表渲染，并为每个任务分配页面内唯一的 ID。
 * 任务失败时把错误交回原调用方，后续任务仍会按顺序运行。
 * @param render 接收图表 ID 并完成初始化、渲染和事件绑定的异步任务。
 * @returns 当前任务单独的完成状态。
 */
export function enqueueDiagram(render: (id: string) => Promise<void>): Promise<void> {
  const id = `mermaid-diagram-${++queue.sequence}`;

  const run = (): Promise<void> => {
    return render(id);
  };

  queue.pending = queue.pending.then(run, run);

  return queue.pending;
}
