/** 构建阶段和浏览器共享的附件结构，不包含本机绝对路径。 */
// 文件节点含预览数据，目录节点仅含子节点；kind 是两类节点的区分字段。
interface IAttachmentFile {
  kind: "text" | "image" | "pdf" | "audio" | "video" | "file";
  path: string;
  url: string;
  size: string;
  source: string;
  markup: string;
}
interface IAttachmentDirectory {
  kind: "directory";
  path: string;
  children: TAttachmentNode[];
}
type TAttachmentNode = IAttachmentFile | IAttachmentDirectory;

/**
 * 深度优先展开所有目录，保留构建生成的文件顺序。
 * @param nodes 当前层的文件与目录节点。
 * @returns 按树中顺序排列的文件列表，不包含目录。
 */
function flattenFiles(nodes: TAttachmentNode[]): IAttachmentFile[] {
  return nodes.flatMap(node => {
    return (node.kind === "directory" ? flattenFiles(node.children) : [
      node
    ]);
  });
}

/**
 * 为附件预览选择默认文件，优先直属 README，再选择首个文本文件。
 * @param nodes 附件根目录中的节点。
 * @returns 可预览的文件，目录树没有文件时返回 undefined。
 */
function defaultFile(nodes: TAttachmentNode[]): IAttachmentFile | undefined {
  const readme = nodes.find(node => {
    return node.kind !== "directory" && (/(?:^|\/)readme\.md$/i).test(node.path);
  });

  if (readme && readme.kind !== "directory") {
    return readme;
  }

  const files = flattenFiles(nodes);

  return files.find(file => {
    return file.kind === "text";
  }) ?? files[0];
}

export type {
  IAttachmentFile as AttachmentFile, IAttachmentDirectory as AttachmentDirectory, TAttachmentNode as AttachmentNode
};

export {
  flattenFiles, defaultFile
};
