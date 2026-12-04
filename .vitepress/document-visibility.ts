/** 首页和文档中心共用的知识分类范围。 */
export const documentSections = [
  { value: 'micro-tools', label: '工具与组件' },
  { value: 'learn', label: '学习笔记' },
  { value: 'projects', label: '项目实践' }
];

export function isVisibleDocument(doc: { relative: string }): boolean {
  return documentSections.some(section => doc.relative.startsWith(`${section.value}/`));
}
