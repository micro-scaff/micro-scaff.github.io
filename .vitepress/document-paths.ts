/** 统一文档地址的比较规则，供阅读记录、搜索和文档索引匹配同一页面。 */

/**
 * 对单个路径片段先解码再编码，避免重复编码和把编码过的斜杠误认成分隔符。
 * @param segment 不含路径分隔符的原始片段。
 * @returns 统一百分号转义、保留无效百分号原意的路径片段。
 */
function encodeSegment(segment: string): string {
  let decoded = segment;

  try {
    decoded = decodeURIComponent(segment);
  } catch {

    // 未配对的百分号视为文件名中的普通字符。
  }

  return encodeURIComponent(decoded).replaceAll(/[!'()*]/g, char => {

    // 正则只匹配非空 ASCII 字符。
    return `%${Number(char.codePointAt(0)).toString(16).toUpperCase()}`;
  });
}

/**
 * 统一前导斜杠并逐段编码路径。
 * @param value 站点基址或待比较的路径。
 * @returns 以斜杠开头的转义路径。
 */
function encodePath(value: string): string {
  const segments = value.replace(/^\/+/, "").split("/").map(segment => {
    return encodeSegment(segment);
  });

  return `/${segments.join("/")}`;
}

/**
 * 移除站点前缀、查询、锚点和页面扩展名，合并目录首页的不同访问形式。
 * @param pathname 文档的绝对网址或站内路径。
 * @param base 部署的站点基址，默认为根目录。
 * @returns 用于比较的路径键，根目录始终为 /。导航时应保留原始 URL。
 */
export function normalizeDocumentUrl(pathname: string, base = "/"): string {
  let raw = pathname.trim();

  if ((/^https?:\/\//i).test(raw)) {
    try {
      raw = new URL(raw).pathname;
    } catch { /* 无效网址继续按相对路径处理。 */ }
  }

  let key = encodePath(raw.split(/[?#]/, 1)[0]);

  const basePath = encodePath(base).replace(/\/+$/, "");

  if (basePath && basePath !== "/.") {
    if (key === basePath) {
      key = "/";
    } else if (key.startsWith(`${basePath}/`)) {
      key = key.slice(basePath.length);
    }
  }

  return key.replace(/\/index(?:\.html|\.md)?\/?$/i, "/").
      replace(/\.(?:html|md)$/i, "").replace(/\/+$/, "") || "/";
}
