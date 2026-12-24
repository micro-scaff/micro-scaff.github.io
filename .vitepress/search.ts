/** 站点搜索索引和浏览器查询共享同一套分词规则。 */

/**
 * 提取中文词语和英文单词，忽略空白和标点。VitePress 会将函数序列化到客户端，
 * 因此分词器必须在函数内创建，避免依赖仅构建端存在的变量。
 * @param text 待索引的标题、正文或用户输入的搜索词。
 * @returns 转为小写且保留原始顺序的词元。
 */
export function tokenizeDocumentation(text: string): string[] {
  const segmenter = new Intl.Segmenter("zh-CN", {
    granularity: "word"
  });

  return [
    ...segmenter.segment(text)
  ].
      filter(segment => {
        return segment.isWordLike;
      }).
      map(segment => {
        return segment.segment.toLowerCase();
      });
}
