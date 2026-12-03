import fs from "node:fs";
import path from "node:path";
import type MarkdownIt from "markdown-it";
import { createHighlighter } from "shiki";

// 扩展名决定预览方式；未知格式保留下载入口，避免把二进制内容当作代码。
const languages: Record<string, string> = {
  md: "markdown", mdx: "markdown", toml: "toml", json: "json", jsonc: "jsonc",
  yaml: "yaml", yml: "yaml", js: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", jsx: "jsx", tsx: "tsx", vue: "vue", html: "html", htm: "html",
  css: "css", scss: "scss", less: "less", sh: "bash", bash: "bash", zsh: "bash",
  py: "python", sql: "sql", xml: "xml", svg: "xml", txt: "text", log: "text",
  ini: "ini", conf: "text", env: "dotenv", csv: "text", go: "go", rs: "rust",
  java: "java", c: "c", cpp: "cpp", h: "c", rb: "ruby", php: "php"
};
const encode = (value: string) => encodeURIComponent(value).replace(/'/g, "%27");

/** 在构建阶段统一转换 assets 附件引用，正文和 packages 源文件无需添加标记。 */
export async function createSourcePreviewPlugin() {
  const root = path.resolve(import.meta.dirname, "../../src");
  const highlighter = await createHighlighter({
    themes: ["github-light", "github-dark"],
    langs: [...new Set(Object.values(languages).filter(lang => lang !== "text"))]
  });

  return (markdown: MarkdownIt): void => {
    markdown.core.ruler.after("inline", "source-preview", state => {
      for (const block of state.tokens) {
        const tokens = block.children ?? [];
        for (let index = 0; index < tokens.length; index++) {
          const token = tokens[index];
          if (token.type !== "link_open" && token.type !== "image") continue;
          const href = token.attrGet(token.type === "image" ? "src" : "href") ?? "";
          // 外部地址、锚点不接管；支持 ./assets、../assets 和站内绝对路径。
          if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(href)) continue;
          const rawPath = href.split(/[?#]/, 1)[0];
          const pathname = decodeURIComponent(rawPath);
          if (!pathname.split("/").includes("assets") || !state.env.path) continue;
          const file = pathname.startsWith("/")
            ? path.resolve(root, `.${pathname}`)
            : path.resolve(path.dirname(state.env.path), pathname);
          const relative = path.relative(root, file).replace(/\\/g, "/");
          if (relative.startsWith("../") || path.isAbsolute(relative) || !relative.split("/").includes("assets")) {
            throw new Error(`附件路径超出站点目录：${href}`);
          }
          if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
            throw new Error(`附件不存在：${href}（${state.env.path}）`);
          }
          const ext = path.extname(file).slice(1).toLowerCase();
          const kind = /^(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/.test(ext) ? "image"
            : ext === "pdf" ? "pdf"
            : /^(mp3|wav|ogg|m4a|aac|flac|opus)$/.test(ext) ? "audio"
            : /^(mp4|webm|mov|m4v|ogv)$/.test(ext) ? "video"
            : languages[ext] || !ext ? "text" : "file";
          // 公共附件由复制脚本同步；URL 保留真实目录，标题只显示 assets 之后的路径。
          // 保留查询参数及 PDF 的 #page= 等定位信息。
          const url = `/attachments/${relative.split("/").map(encodeURIComponent).join("/")}${href.slice(rawPath.length)}`;
          const displayPath = relative.split("/").slice(relative.split("/").indexOf("assets") + 1).join("/");
          let source = "";
          let markup = "";
          if (kind === "text") {
            source = fs.readFileSync(file, "utf8");
            markup = highlighter.codeToHtml(source, {
              lang: languages[ext] ?? "text",
              themes: { light: "github-light", dark: "github-dark" }
            });
          }
          // 属性编码避免源码中的 HTML、引号和 Vue 插值参与模板编译。
          const opening = `<SourcePreview path="${encode(displayPath)}" url="${encode(url)}" kind="${kind}" size="${fs.statSync(file).size}" source="${encode(source)}" markup="${encode(markup)}">`;
          if (token.type === "image") {
            const alt = markdown.utils.escapeHtml(token.content);
            token.type = "html_inline";
            token.content = `${opening}<img src="${markdown.utils.escapeHtml(url)}" alt="${alt}" data-no-preview></SourcePreview>`;
            continue;
          }
          token.type = "html_inline";
          token.content = opening;
          for (let end = index + 1; end < tokens.length; end++) {
            if (tokens[end].type === "link_close") {
              // 图片链接外层已接管预览，内层图片无需再生成一个弹层。
              for (const child of tokens.slice(index + 1, end)) {
                if (child.type === "image") child.attrSet("data-no-preview", "");
              }
              tokens[end].type = "html_inline";
              tokens[end].content = "</SourcePreview>";
              index = end;
              break;
            }
          }
        }
      }
    });
  };
}
