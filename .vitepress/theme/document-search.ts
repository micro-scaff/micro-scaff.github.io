/** 为文档中心的全部文档、最近阅读和收藏提供一致的多关键词检索。 */
import type {
  CatalogDocument
} from "./document-catalog";

/**
 * 统一查询和可检索内容中的全半角与大小写。
 * @param value 用户输入或目录中的原始文本。
 * @returns 适合逐词比较的字符串。
 */
function normalizeText(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("zh-CN");
}

/**
 * 每次筛选只拆分一次关键词。普通文档保留标题和文件名检索，项目文档还可组合项目名和相对路径。
 * @param query 筛选框文本，关键词用空白分隔。
 * @returns 判断目录项是否命中全部关键词的函数，空查询匹配所有文档。
 */
export function createDocumentMatcher(query: string): (doc: CatalogDocument) => boolean {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);

  return doc => {
    if (terms.length === 0) {
      return true;
    }

    const file = doc.relative.replace(/\.md$/i, "");

    const source = file.startsWith("projects/") ? file.slice("projects/".length) : file.split("/").pop();

    const text = normalizeText(`${doc.title} ${doc.projectName ?? ""} ${source}`);

    return terms.every(term => {
      return text.includes(term);
    });
  };
}
