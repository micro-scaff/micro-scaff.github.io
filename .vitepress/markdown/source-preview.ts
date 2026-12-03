import fs from "node:fs";
import path from "node:path";
import type { MarkdownRenderer } from "vitepress";
import { createHighlighter } from "shiki";
import { createDirectoryArchive } from "./directory-archive.ts";
import type { AttachmentFile, AttachmentNode } from "../theme/attachment-tree.ts";

// 扩展名决定预览方式；未知格式保留下载入口，避免把二进制内容当作代码。
const languages: Record<string,
  string> = {
  md: "markdown",
  mdx: "markdown",
  toml: "toml",
  json: "json",
  jsonc: "jsonc",
  yaml: "yaml",
  yml: "yaml",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  jsx: "jsx",
  tsx: "tsx",
  vue: "vue",
  html: "html",
  htm: "html",
  css: "css",
  scss: "scss",
  less: "less",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  py: "python",
  sql: "sql",
  xml: "xml",
  svg: "xml",
  txt: "text",
  log: "text",
  ini: "ini",
  conf: "text",
  env: "dotenv",
  csv: "text",
  go: "go",
  rs: "rust",
  java: "java",
  c: "c",
  cpp: "cpp",
  h: "c",
  rb: "ruby",
  php: "php"
};
// 组件属性可能包含任意源码，统一编码，避免 Markdown/Vue 编译器重新解释内容。
const encode = (value: string) => encodeURIComponent(value).replace(/'/g, "%27");

/** 在构建阶段统一转换 assets 附件引用，正文和 packages 源文件无需添加标记。 */
export async function createSourcePreviewPlugin() {
  // 只从生成后的站点源码读取附件，绝对路径不进入前端产物。
  const root = path.resolve(import.meta.dirname, "../../src");
  const highlighter = await createHighlighter({
    themes: ["github-light", "github-dark"],
    langs: [...new Set(Object.values(languages).filter(lang => lang !== "text"))]
  });

  // 单文件引用与目录树使用相同的高亮、下载路径及文件类型规则。
  function readFile(file: string, suffix = ""): AttachmentFile {
    const relative = path.relative(root, file).replace(/\\/g, "/");
    const ext = path.extname(file).slice(1).toLowerCase();
    const language = Object.hasOwn(languages, ext) ? languages[ext] : undefined;
    const kind: AttachmentFile["kind"] = /^(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/.test(ext) ? "image"
      : ext === "pdf" ? "pdf"
      : /^(mp3|wav|ogg|m4a|aac|flac|opus)$/.test(ext) ? "audio"
      : /^(mp4|webm|mov|m4v|ogv)$/.test(ext) ? "video"
      : language || !ext ? "text" : "file";
    const source = kind === "text" ? fs.readFileSync(file, "utf8") : "";
    return {
      kind,
      path: relative.split("/").slice(relative.split("/").indexOf("assets") + 1).join("/"),
      url: `/attachments/${relative.split("/").map(encodeURIComponent).join("/")}${suffix}`,
      size: String(fs.statSync(file).size),
      source,
      markup: kind === "text" ? highlighter.codeToHtml(source, {
        lang: language ?? "text",
        themes: { light: "github-light", dark: "github-dark" }
      }) : ""
    };
  }

  /** 递归保存目录结构，文件节点共享单文件预览的数据格式。 */
  function readDirectory(directory: string): AttachmentNode[] {
    return fs.readdirSync(directory, { withFileTypes: true })
      // 不展开依赖、Git 元数据或符号链接；保留 .agents/.codex 等源码目录。
      .filter(entry => !["node_modules", ".git", ".DS_Store"].includes(entry.name) && !entry.isSymbolicLink())
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name, "zh-CN"))
      .flatMap((entry): AttachmentNode[] => {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          const relative = path.relative(root, file).replace(/\\/g, "/");
          return [{
            kind: "directory",
            path: relative.split("/").slice(relative.split("/").indexOf("assets") + 1).join("/"),
            children: readDirectory(file)
          }];
        }
        return entry.isFile() ? [readFile(file)] : [];
      });
  }

  return (markdown: MarkdownRenderer): void => {
    // 在 inline 解析后处理 token，代码围栏和行内代码中的示例链接不会被误转换。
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
          if (!fs.existsSync(file)) {
            throw new Error(`附件不存在：${href}（${state.env.path}）`);
          }
          // 真实路径也必须位于站点源码内，防止符号链接绕过相对路径检查。
          const actualRelative = path.relative(fs.realpathSync(root), fs.realpathSync(file));
          if (actualRelative === ".." || actualRelative.startsWith(`..${path.sep}`) || path.isAbsolute(actualRelative)) {
            throw new Error(`附件路径超出站点目录：${href}`);
          }
          const directory = fs.statSync(file).isDirectory();
          if (!directory && !fs.statSync(file).isFile()) throw new Error(`无效的附件：${href}`);
          // 目录引用生成文件树而不是误报“附件不存在”；空目录也可正常打开。
          const attachment = directory ? {
            kind: "directory",
            path: relative.split("/").slice(relative.split("/").indexOf("assets") + 1).join("/"),
            // 下载目标绑定原始引用目录，不随右侧所选文件改变。
            url: createDirectoryArchive(file, path.resolve(root, "../public/attachment-archives")),
            size: "0",
            source: "",
            markup: ""
          } : readFile(file, href.slice(rawPath.length));
          const tree = directory ? ` tree="${encode(JSON.stringify(readDirectory(file)))}"` : "";
          // 属性编码避免源码中的 HTML、引号和 Vue 插值参与模板编译。
          const opening = `<SourcePreview path="${encode(attachment.path)}" url="${encode(attachment.url)}" kind="${attachment.kind}" size="${attachment.size}" source="${encode(attachment.source)}" markup="${encode(attachment.markup)}"${tree}>`;
          // 普通图片保留原文缩略图，同时禁用旧图片查看器，避免两个弹层同时打开。
          if (token.type === "image") {
            const alt = markdown.utils.escapeHtml(token.content);
            token.type = "html_inline";
            token.content = `${opening}<img src="${markdown.utils.escapeHtml(attachment.url)}" alt="${alt}" data-no-preview></SourcePreview>`;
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
