/** 根据当前标题及所有祖先标题匹配关键词，返回需显示和展开的侧栏节点。 */
interface ISidebarEntry<T> {
  value: T;
  title: string;
  isLink: boolean;
  children: ISidebarEntry<T>[];
}

/**
 * 统一侧栏关键词和标题的字符形式与大小写。
 * @param value 用户输入或目录标题。
 * @returns 去除首尾空白的可匹配文本。
 */
function normalize(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("zh-CN").trim();
}

/**
 * 逐层匹配关键词，保留命中项和通往命中项的父级目录。
 * @param entries 原始侧栏的顶层节点集合。
 * @param search 用户输入的筛选词，多个词以空白分隔。
 * @returns 可见节点、需展开的祖先和命中文档数。
 */
function filterSidebar<T>(entries: ISidebarEntry<T>[], search: string): {
  visible: Set<T>;
  expanded: Set<T>;
  count: number;
} {
  const terms = normalize(search).split(/\s+/u).filter(Boolean);

  const visible = new Set<T>();

  const expanded = new Set<T>();

  let count = 0;

  /**
   * 先检查子目录再决定是否保留本层路径，仅对文档链接计数。
   * @param entry 本次访问的树节点。
   * @param parents 已规范化的祖先标题文本。
   * @returns 当前节点或任一后代匹配时返回真。
   */
  function visit(entry: ISidebarEntry<T>, parents: string): boolean {
    const text = `${parents} ${normalize(entry.title)}`.trim();

    // 目录命中时保留其后代，不同关键词可以分别匹配父目录和文件名。
    const matches = terms.every(term => {
      return text.includes(term);
    });

    let childMatches = false;

    for (const child of entry.children) {
      if (visit(child, text)) {
        childMatches = true;
      }
    }

    if (matches && entry.isLink) {
      count += 1;
    }

    if (childMatches) {
      expanded.add(entry.value);
    }

    if (!matches && !childMatches) {
      return false;
    }

    visible.add(entry.value);

    return true;
  }

  for (const entry of entries) {
    visit(entry, "");
  }

  return {
    visible,
    expanded,
    count
  };
}

export type { ISidebarEntry as SidebarEntry };

export { filterSidebar };
