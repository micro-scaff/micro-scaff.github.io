import type { MarkdownRenderer } from "vitepress";

/** Classify destinations, independently of whether a link opens a new tab. */
export function linkKindPlugin(markdown: MarkdownRenderer): void {
  const renderLink = markdown.renderer.rules.link_open;
  markdown.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const token = tokens[index];
    const href = token.attrGet("href") ?? "";
    let kind = "internal";
    if (/^(?:https?:)?\/\//i.test(href)) {
      try {
        const url = new URL(href, "https://micro-scaff.github.io");
        kind = url.hostname === "micro-scaff.github.io" ? "internal" : "external";
      } catch {
        kind = "external";
      }
    } else if (/^[a-z][a-z\d+.-]*:/i.test(href)) {
      kind = "protocol";
    }
    token.attrJoin("class", `doc-link-${kind}`);
    return renderLink ? renderLink(tokens, index, options, env, self) : self.renderToken(tokens, index, options);
  };
}
