/** 构建阶段和浏览器共享的附件结构，不包含本机绝对路径。 */
export interface AttachmentFile {
  kind: "text" | "image" | "pdf" | "audio" | "video" | "file";
  path: string;
  url: string;
  size: string;
  source: string;
  markup: string;
}
export interface AttachmentDirectory {
  kind: "directory";
  path: string;
  children: AttachmentNode[];
}
export type AttachmentNode = AttachmentFile | AttachmentDirectory;

export function flattenFiles(nodes: AttachmentNode[]): AttachmentFile[] {
  return nodes.flatMap(node => node.kind === "directory" ? flattenFiles(node.children) : [node]);
}

/** 优先打开目录直属 README，其次是第一个文本文件，最后是可用附件。 */
export function defaultFile(nodes: AttachmentNode[]): AttachmentFile | undefined {
  const readme = nodes.find(node => node.kind !== "directory" && /(?:^|\/)readme\.md$/i.test(node.path));
  if (readme && readme.kind !== "directory") return readme;
  const files = flattenFiles(nodes);
  return files.find(file => file.kind === "text") ?? files[0];
}
