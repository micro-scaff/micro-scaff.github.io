/** 在构建阶段解析 assets 附件并生成预览数据，避免浏览器直接接触本机绝对路径。 */
import type Token from "markdown-it/lib/token.mjs";
import type {
  MarkdownRenderer
} from "vitepress";
import {
  createHighlighter
} from "shiki";

import fs from "node:fs";
import path from "node:path";

import {
  createDirectoryArchive
} from "./directory-archive.ts";
import type {
  AttachmentFile,
  AttachmentNode
} from "../theme/attachment-tree.ts";

// 扩展名决定预览方式；未知格式保留下载入口，避免把二进制内容当作代码。
const languages: Record<string, string> = {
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

/**
 * 对组件属性中的任意源码进行编码，避免 Markdown 和 Vue 重新解析标签、引号或插值。
 * @param value 文件内容、路径或已序列化的目录树。
 * @returns 前端组件可用 decodeURIComponent 还原的字符串。
 */
const encode = (value: string): string => {
  return encodeURIComponent(value).replaceAll("'", "%27");
};

/**
 * 从扩展名推断预览方式，SVG 优先按图片处理，无法识别的二进制格式只提供下载。
 * @param ext 不带点的小写扩展名。
 * @param language 可选的代码高亮语言。
 * @returns 预览组件支持的文件类别。
 */
function getFileKind(ext: string, language?: string): AttachmentFile["kind"] {
  if ((/^(?:png|jpe?g|gif|webp|avif|bmp|ico|svg)$/).test(ext)) {
    return "image";
  }

  if (ext === "pdf") {
    return "pdf";
  }

  if ((/^(?:mp3|wav|ogg|m4a|aac|flac|opus)$/).test(ext)) {
    return "audio";
  }

  if ((/^(?:mp4|webm|mov|m4v|ogv)$/).test(ext)) {
    return "video";
  }

  return language || !ext ? "text" : "file";
}

/**
 * 截取附件根目录下的显示路径。发布 URL 仍使用带文档分区的完整路径。
 * @param relative 相对站点源码目录的正斜线路径。
 * @returns 附件树中使用的相对路径。
 */
function getAttachmentPath(relative: string): string {
  const segments = relative.split("/");

  return segments.slice(segments.indexOf("assets") + 1).join("/");
}

/**
 * 替换单个附件链接的起止节点，同时保留链接中间的强调、文本和图片等内容。
 * @param tokens 当前段落的行内节点。
 * @param index 附件链接起始节点的下标。
 * @param opening 已编码的预览组件起始标签。
 * @returns 对应结束节点的下标，缺少闭合链接时保留原文并返回起始下标。
 */
function replaceLink(tokens: Token[], index: number, opening: string): number {
  for (let end = index + 1; end < tokens.length; end++) {
    const child = tokens[end];

    if (child.type === "image") {

      // 外层链接接管预览，避免嵌套图片触发第二个弹层。
      child.attrSet("data-no-preview", "");
    } else if (child.type === "link_close") {
      tokens[index].type = "html_inline";
      tokens[index].content = opening;
      child.type = "html_inline";
      child.content = "</SourcePreview>";

      return end;
    }
  }

  return index;
}

/**
 * 构建高亮器并生成附件预览插件，单个文件和目录共用高亮及下载规则。
 * @param root 生成后的站点源码目录，默认为仓库的 src。测试可传入隔离的站点目录。
 * @returns 可以直接传给 markdown.use 的插件。
 */
export async function createSourcePreviewPlugin(root = path.resolve(import.meta.dirname, "../../src")): Promise<(markdown: MarkdownRenderer) => void> {

  const highlighter = await createHighlighter({
    themes: [
      "github-light",
      "github-dark"
    ],
    langs: [
      ...new Set(Object.values(languages).filter(lang => {
        return lang !== "text";
      }))
    ]
  });

  /**
   * 读取附件元数据并按需生成可切换主题的代码高亮。
   * @param file 已通过目录边界校验的文件绝对路径。
   * @param suffix URL 的查询与锚点，目录节点内的文件默认不带后缀。
   * @returns 浏览器展示、下载单个附件所需的数据。
   */
  function readFile(file: string, suffix = ""): AttachmentFile {
    const relative = path.relative(root, file).replaceAll("\\", "/");

    const ext = path.extname(file).slice(1).toLowerCase();

    const language = Object.hasOwn(languages, ext) ? languages[ext] : undefined;

    const kind = getFileKind(ext, language);

    const source = kind === "text" ? fs.readFileSync(file, "utf8") : "";

    const segments = relative.split("/").map(segment => {
      return encodeURIComponent(segment);
    });

    return {
      kind,
      path: getAttachmentPath(relative),
      url: `/attachments/${segments.join("/")}${suffix}`,
      size: String(fs.statSync(file).size),
      source,
      markup: kind === "text" ? highlighter.codeToHtml(source, {
        lang: language ?? "text",
        themes: {
          light: "github-light",
          dark: "github-dark"
        }
      }) : ""
    };
  }

  /**
   * 保留空目录并优先显示子目录，跳过依赖、Git 元数据和符号链接。
   * @param directory 已验证的附件目录绝对路径。
   * @returns 目录和文件节点构成的预览树。
   */
  function readDirectory(directory: string): AttachmentNode[] {
    const entries = fs.readdirSync(directory, {
      withFileTypes: true
    });

    // 不展开依赖、Git 元数据或符号链接，保留 .agents/.codex 等源码目录。
    return entries.filter(entry => {
      return ![
        "node_modules",
        ".git",
        ".DS_Store"
      ].includes(entry.name) && !entry.isSymbolicLink();
    }).
        toSorted((a, b) => {
          return Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name, "zh-CN");
        }).
        flatMap((entry): AttachmentNode[] => {
          const file = path.join(directory, entry.name);

          if (entry.isDirectory()) {
            const relative = path.relative(root, file).replaceAll("\\", "/");

            return [
              {
                kind: "directory",
                path: getAttachmentPath(relative),
                children: readDirectory(file)
              }
            ];
          }

          return entry.isFile() ? [
            readFile(file)
          ] : [];
        });
  }

  /**
   * 仅在行内解析完成后转换本地附件，代码围栏、普通链接和站外地址保持原样。
   * @param tokens 单个段落中的行内节点。
   * @param documentPath 当前文档绝对路径，用于解析相对引用。
   * @param markdown 提供 HTML 转义方法的渲染器。
   * @returns {void} 无返回值。
   */
  function replaceAttachments(tokens: Token[], documentPath: string, markdown: MarkdownRenderer): void {
    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index];

      if (token.type !== "link_open" && token.type !== "image") {
        continue;
      }

      const href = token.attrGet(token.type === "image" ? "src" : "href") ?? "";

      // 外部地址、锚点不接管；支持 ./assets、../assets 和站内绝对路径。
      if ((/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i).test(href)) {
        continue;
      }

      const [
        rawPath
      ] = href.split(/[?#]/, 1);

      const pathname = decodeURIComponent(rawPath);

      if (!pathname.split("/").includes("assets")) {
        continue;
      }

      const file = pathname.startsWith("/")
        ? path.resolve(root, `.${pathname}`)
        : path.resolve(path.dirname(documentPath), pathname);

      const relative = path.relative(root, file).replaceAll("\\", "/");

      if (relative.startsWith("../") || path.isAbsolute(relative) || !relative.split("/").includes("assets")) {
        throw new Error(`附件路径超出站点目录：${href}`);
      }

      if (!fs.existsSync(file)) {
        throw new Error(`附件不存在：${href}（${documentPath}）`);
      }

      // 真实路径也必须位于站点源码内，防止符号链接绕过相对路径检查。
      const actualRelative = path.relative(fs.realpathSync(root), fs.realpathSync(file));

      if (actualRelative === ".." || actualRelative.startsWith(`..${path.sep}`) || path.isAbsolute(actualRelative)) {
        throw new Error(`附件路径超出站点目录：${href}`);
      }

      const stat = fs.statSync(file);

      const directory = stat.isDirectory();

      if (!directory && !stat.isFile()) {
        throw new Error(`无效的附件：${href}`);
      }

      // 目录引用生成文件树而不是误报“附件不存在”；空目录也可正常打开。
      const attachment = directory ? {
        kind: "directory",
        path: getAttachmentPath(relative),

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

      index = replaceLink(tokens, index, opening);
    }
  }

  return (markdown: MarkdownRenderer): void => {
    markdown.core.ruler.after("inline", "source-preview", state => {
      if (!state.env.path) {
        return;
      }

      for (const block of state.tokens) {
        if (block.children) {
          replaceAttachments(block.children, state.env.path, markdown);
        }
      }
    });
  };
}
