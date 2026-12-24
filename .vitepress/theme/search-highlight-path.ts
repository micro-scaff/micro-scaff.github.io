/** 统一搜索结果与当前文档的路径格式，避免路由规范化导致高亮丢失。 */

/**
 * 将目录首页及 Markdown、HTML 地址归一到同一文档路径。
 * @param pathname 跳转目标或当前页面的 URL 路径。
 * @returns 去除扩展名和尾随斜线后的路径，根目录返回 /。
 */
export function normalizeSearchPath(pathname: string): string {
  let value = pathname;

  try {
    value = decodeURIComponent(value);
  } catch { /* 遇到不完整编码时保留原始路径。 */ }

  return value.replace(/\.(?:html|md)$/i, "").replace(/(?:^|\/)index$/i, "").replace(/\/+$/, "") || "/";
}
