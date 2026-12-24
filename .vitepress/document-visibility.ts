/** 首页和文档中心共用的知识分类范围。 */
export const documentSections = [
  {
    value: "micro-tools",
    label: "工具与组件"
  },
  {
    value: "learn",
    label: "学习笔记"
  },
  {
    value: "projects",
    label: "项目实践"
  }
];

/**
 * 用相对路径的完整目录前缀判断文档是否参与首页和文档中心的展示。
 * @param doc 包含站点相对路径的目录记录。
 * @param doc.relative 相对于站点源码根目录的文档路径。
 * @returns 所属分区可见时返回 true，隐藏分区仍允许被直接访问。
 */
export function isVisibleDocument(doc: { relative: string }): boolean {
  return documentSections.some(section => {
    return doc.relative.startsWith(`${section.value}/`);
  });
}
