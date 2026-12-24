/** 为正文链接标注目标类型，供主题区分站内、站外和自定义协议。 */
import type {
  MarkdownRenderer
} from "vitepress";

/**
 * 扩展链接起始标签的渲染，在保留原有属性和打开方式的同时添加分类样式。
 * @param markdown 当前页面使用的 Markdown 渲染器。
 * @returns {void} 无返回值。
 */
export function linkKindPlugin(markdown: MarkdownRenderer): void {
  const renderLink = markdown.renderer.rules.link_open;

  /**
   * 判断 URL 所属站点后交给已注册的渲染规则生成 HTML。
   * @param tokens 本段行内节点。
   * @param index 链接起始节点下标。
   * @param options 当前 Markdown 渲染配置。
   * @param env 当前页面的渲染上下文。
   * @param self Markdown 默认渲染器。
   * @returns 含链接分类样式的起始标签。
   */
  markdown.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const token = tokens[index];

    const href = token.attrGet("href") ?? "";

    let kind = "internal";

    if ((/^(?:https?:)?\/\//i).test(href)) {
      try {
        const url = new URL(href, "https://micro-scaff.github.io");

        kind = url.hostname === "micro-scaff.github.io" ? "internal" : "external";
      } catch {
        kind = "external";
      }
    } else if ((/^[a-z][a-z\d+.-]*:/i).test(href)) {
      kind = "protocol";
    }

    token.attrJoin("class", `doc-link-${kind}`);

    return renderLink ? renderLink(tokens, index, options, env, self) : self.renderToken(tokens, index, options);
  };
}
