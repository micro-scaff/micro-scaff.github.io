/** 将各项目文档和静态资源复制到站点，按目标页面地址重写正文链接。 */
import {
  Lexer,
  walkTokens
} from "marked";

import fs from "node:fs";
import path from "node:path";

import {
  registerDocument
} from "./utils/document-catalog.js";
import {
  projectRoot
} from "./utils/execute-file-copy-constants.js";
import projects from "../.vitepress/projects.ts";
import {
  resolveProjects
} from "../.vitepress/project-documents.ts";

const outputRoot = path.join(projectRoot, "src/projects");

/**
 * VitePress 只会把 public 中的文件按原路径复制到最终 dist。
 * JSON、PDF 等通过普通链接引用的附件不会自动进入构建产物，因此项目附件
 * 还需要同步到这里，最终 URL 才能与 Markdown 中生成的链接保持一致。
 */
const publicOutputRoot = path.join(projectRoot, "public/projects");

const legacyPublicOutputRoot = path.join(projectRoot, "public/src/projects");

/**
 * 统一为正斜线分隔的相对路径，供跨平台文件匹配与链接生成。
 * @param {string} filePath 系统文件路径。
 * @returns {string} 使用正斜线的路径。
 */
function normalizePath(filePath) {
  return filePath.replaceAll("\\", "/");
}

/**
 * 将链接拆分为文件路径和 ?query/#hash，重写路径时保留后两者。
 * @param {string} link 需要重写的原始链接。
 * @returns {{pathname: string, suffix: string}} 解码后的路径和原样保留的查询、锚点。
 */
function splitLink(link) {
  const match = link.match(/^([^?#]*)([?#].*)?$/);

  const raw = match?.[1] ?? link;

  const pathname = raw.split("/").map(segment => {
    try {
      const decoded = decodeURIComponent(segment);

      // 编码后的井号可以属于文件名，编码后的分隔符不应改变目录层级。
      return (/[/\\]/).test(decoded) || decoded.includes("\0") ? segment : decoded;
    } catch {

      // 未配对的百分号可能是文件名的一部分，其他路径段仍正常解码。
      return segment;
    }
  }).join("/");

  return {
    pathname,
    suffix: match?.[2] ?? ""
  };
}

/**
 * 逐段编码磁盘路径，避免文件名中的 #、? 或括号被当成链接语法。
 * @param {string} filename 已解析的文件路径或分支名。
 * @returns {string} 保留目录分隔符的链接路径。
 */
function encodePath(filename) {
  return normalizePath(filename).split("/").map(segment => {
    return encodeURIComponent(segment).replaceAll("(", "%28").replaceAll(")", "%29");
  }).join("/");
}

/**
 * 当 Markdown 指向没有复制进站点的源码时，将相对路径转换为 GitHub 链接。
 * 文件使用 blob，目录使用 tree；仓库根目录直接返回仓库首页。
 * @param {object} project 目标项目及其仓库列表。
 * @param {string} sourcePath 被引用文件或目录的绝对路径。
 * @param {boolean} image 图片使用原始文件地址，普通链接打开仓库浏览页。
 * @returns {string | undefined} 对应的 GitHub 地址，未匹配仓库时为空。
 */
function createRepositoryLink(project, sourcePath, image) {
  const repository = project.repositories.find(item => {
    const repositoryRoot = path.resolve(projectRoot, item.root);

    return sourcePath === repositoryRoot
      || sourcePath.startsWith(`${repositoryRoot}${path.sep}`);
  });

  if (!repository) {
    return undefined;
  }

  const repositoryRoot = path.resolve(projectRoot, repository.root);

  const relativePath = normalizePath(path.relative(repositoryRoot, sourcePath));

  if (!relativePath) {
    return repository.url;
  }

  const type = fs.statSync(sourcePath, {
    throwIfNoEntry: false
  })?.isDirectory() ? "tree" : "blob";

  const target = `${encodePath(repository.branch)}/${encodePath(relativePath)}`;

  if (image && repository.url.startsWith("https://github.com/")) {
    const name = repository.url.slice("https://github.com/".length);

    return `https://raw.githubusercontent.com/${name}/${target}`;
  }

  return `${repository.url}/${type}/${target}`;
}

/**
 * 根据两个输出文件的位置生成站点内部相对链接。
 * @param {string} currentTarget 当前页面的输出路径。
 * @param {string} linkedTarget 目标文件的输出路径。
 * @param {string} suffix 查询参数及锚点。
 * @returns {string} 可从当前页面访问的站内相对地址。
 */
function createSiteLink(currentTarget, linkedTarget, suffix) {
  let relativePath = normalizePath(path.relative(path.dirname(currentTarget), linkedTarget));

  if (!relativePath.startsWith("../")) {
    relativePath = `./${relativePath}`;
  }

  return `${encodePath(relativePath)}${suffix}`;
}

/**
 * 转义 HTML 文本和双引号属性中的特殊字符。
 * @param {string} value 链接文案或地址。
 * @returns {string} 可写入 HTML 的字符串。
 */
function escapeHtml(value) {
  return value.
      replaceAll("&", "&amp;").
      replaceAll("<", "&lt;").
      replaceAll(">", "&gt;").
      replaceAll("\"", "&quot;");
}

/**
 * 新标签页链接同时添加 rel，避免目标页面获得 opener 引用。
 * @param {string} label 链接中展示的文本。
 * @param {string} href 已转换的目标地址。
 * @returns {string} 用于新标签页的 HTML 链接。
 */
function createNewTabLink(label, href) {
  return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
}

/**
 * 原生 HTML 链接不会经过 VitePress 的 Markdown 路由转换，因此需要显式把
 * foo.md 转成 foo.html，把目录入口 index.md 转成对应目录。
 * @param {string} href Markdown 文档地址。
 * @returns {string} 保留查询参数和锚点的发布地址。
 */
function createRenderedPageLink(href) {
  const [
    pathname
  ] = href.split(/[?#]/, 1);

  const page = pathname.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, ".html");

  return page + href.slice(pathname.length);
}

/**
 * 生成文档源路径解析器。目录别名只在完整目录段上生效，并优先匹配更深的目录。
 * 例如聚合仓中的 flow-talk-server/ 实际检出到同级子仓库，切换目录后还需兼容旧文档名。
 * @param {object} project 归属项目的别名与仓库配置。
 * @returns {(source: string) => string} 将文档内的相对引用映射到实际检出位置的函数。
 */
function createAliasResolver(project) {
  const aliases = new Map();

  const folders = [];

  const entries = Object.entries(project.linkAliases ?? {});

  for (const [
    source,
    target
  ] of entries) {
    const from = path.resolve(projectRoot, source);

    const to = path.resolve(projectRoot, target);

    aliases.set(from, to);

    if (fs.statSync(to, {
      throwIfNoEntry: false
    })?.isDirectory()) {
      folders.push({
        from,
        to
      });
    }
  }

  const ordered = folders.toSorted((a, b) => {
    return b.from.length - a.from.length;
  });

  return source => {
    if (aliases.has(source)) {
      return aliases.get(source);
    }

    const folder = ordered.find(item => {
      return source.startsWith(`${item.from}${path.sep}`);
    });

    if (!folder) {
      return source;
    }

    const target = path.join(folder.to, path.relative(folder.from, source));

    return aliases.get(target) ?? target;
  };
}

/**
 * 使用 Markdown 词法节点定位原文中的链接，保留表格、引用和代码示例的排版。
 * 只识别链接节点，遇到代码或 HTML 时越过整个原文片段，避免误改同名示例。
 * @param {object} block 原始 Markdown 块节点。
 * @param {Function} rewrite 处理链接或图片节点并返回替换后的 Markdown。
 * @returns {string} 仅替换链接后的块内容。
 */
function rewriteBlock(block, rewrite) {
  const {
    raw
  } = block;

  if (!raw.includes("](")) {
    return raw;
  }

  let offset = 0;

  let output = "";

  /**
   * 仅在当前游标之后匹配节点原文，重复出现的同名链接可各自保留上下文。
   * @param {string} source 当前词法节点或代码行在源文档中的文本。
   * @param {string} replacement 需要写入的文本，跳过的示例保持原样。
   * @returns {void} 无返回值。
   */
  function append(source, replacement) {
    const start = raw.indexOf(source, offset);

    if (start === -1) {
      return;
    }

    output += raw.slice(offset, start) + replacement;
    offset = start + source.length;
  }

  walkTokens([
    block
  ], token => {
    if (token.type === "escape" && token.raw === "\\[") {
      append(token.raw, token.raw);

      return;
    }

    if (!token.raw.includes("](")) {
      return;
    }

    if (token.type === "link" || token.type === "image") {
      append(token.raw, rewrite(token));

      // 链接内容中的图片已在改写标签时处理，避免再次遍历误匹配到下一个同名图片。
      token.tokens = [];

      return;
    }

    if ([
      "code",
      "codespan",
      "html"
    ].includes(token.type)) {

      // 嵌套围栏的节点原文已去除列表缩进或引用符，逐行定位才能避开其中的链接示例。
      for (const line of token.raw.split("\n")) {
        if (line.includes("](")) {
          append(line, line);
        }
      }
    } else if (token.type === "text" && !token.tokens) {

      // 兼容旧版部署指南中未加尖括号的空格文件名。只对能命中发布清单的路径生效。
      for (const match of token.raw.matchAll(/(!?)\[([^\]\n]+)\]\(([^()\n]+)\)/g)) {
        const [
          source,
          prefix,
          text,
          href
        ] = match;

        if (href.includes(" ")) {
          append(source, rewrite({
            type: prefix ? "image" : "link",
            raw: source,
            text,
            href,
            legacy: true
          }));
        }
      }
    }
  });

  return output + raw.slice(offset);
}

/**
 * 预先解析整份文档，便于其他页面引用后面的章节。GitHub 会忽略标题中的句点与顿号，
 * VitePress 则将数字间的点转为短横线，并保留中文顿号。仅记录能唯一定位的标题。
 * @param {string} content 原始项目 Markdown 文本。
 * @returns {object} 原始元数据、正文节点、标题别名和换行格式。
 */
function parseProjectPage(content) {

  // 词法分析器会统一换行符。正文重写完成后恢复源文档的换行格式及原始元数据。
  const metadata = content.match(/^\u{FEFF}?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u)?.[0] ?? "";

  const blocks = Lexer.lex(content.slice(metadata.length));

  const anchors = new Map();

  for (const block of blocks) {
    if (block.type !== "heading") {
      continue;
    }

    const heading = block.text.trim().toLowerCase().replaceAll(/\s+/g, "-");

    const github = heading.replaceAll(/[.、]/g, "");

    // 与无标点标题重名或多个章节得到同一别名时，让原有链接决定落点。
    anchors.set(github, anchors.has(github) ? undefined : heading);
  }

  return {
    metadata,
    blocks,
    anchors,
    crlf: content.includes("\r\n")
  };
}

/**
 * 按目标页的真实标题还原 GitHub 省略的标点，再由 VitePress 生成最终锚点。
 * @param {string} suffix 已从链接中分离的查询和片段。
 * @param {object | undefined} page 目标页；附件没有标题表。
 * @returns {string} 保留查询参数和未匹配锚点的后缀。
 */
function resolveFragment(suffix, page) {
  const position = suffix.indexOf("#");

  if (!page || position === -1) {
    return suffix;
  }

  try {
    const key = decodeURIComponent(suffix.slice(position + 1));

    const heading = page.anchors.get(key);

    if (heading && heading !== key) {
      return suffix.slice(0, position + 1) + encodePath(heading);
    }
  } catch {

    // 外部文档可能把百分号当作普通字符，保持原文。
  }

  return suffix;
}

/**
 * 重写复制后会失效的 Markdown 链接：
 * 1. 已扫描的文档和资源指向新的站点相对位置；
 * 2. linkAliases 处理旧文件名和目录入口；
 * 3. 未复制的仓库源码跳转到 GitHub；
 * 4. HTTP、mailto、锚点等外部链接保持不变。
 * @param {object} page 已解析的文档节点和标题索引。
 * @param {object} document 当前页面及其标题、链接配置。
 * @param {object} project 归属项目的别名与仓库配置。
 * @param {Map<string, string>} sourceMap 源文件到发布文件的绝对路径映射。
 * @param {object} context 项目内共享的目录别名和已解析的页面。
 * @returns {string} 更新链接和标题后的 Markdown。
 */
function rewriteMarkdown(page, document, project, sourceMap, context = {}) {
  const {
    resolveAlias = createAliasResolver(project), pages
  } = context;

  const currentSource = path.resolve(projectRoot, document.source);

  const currentTarget = path.resolve(outputRoot, project.id, document.target);

  const newTabLinks = new Set((document.newTabLinks ?? []).map(link => {
    const {
      pathname
    } = splitLink(link);

    return path.resolve(path.dirname(currentSource), pathname);
  }));

  /**
   * 先检查站点已发布的页面与目录首页，未复制的源码再跳转到对应仓库。
   * @param {object} token 已解析的链接或图片节点，href 已移除 Markdown 的尖括号和转义。
   * @returns {string} 保留查询与锚点的链接，外部地址和当前页定位保持原样。
   */
  function rewriteLink(token) {
    const {
      href, raw, text, title
    } = token;

    const image = token.type === "image";

    const label = !image && text.includes("![")
      ? rewriteBlock({
        type: "text",
        raw: text,
        tokens: token.tokens
      }, rewriteLink)
      : text;

    if (!image && href?.startsWith("#")) {
      const fragment = resolveFragment(href, page);

      if (fragment !== href) {
        return raw.replace(`](${href}`, () => {
          return `](${fragment}`;
        });
      }
    }

    if (!href || (/^(?:[a-z][a-z\d+.-]*:|[/#?])/i).test(href)) {
      return label === text ? raw : raw.replace(text, () => {
        return label;
      });
    }

    const {
      pathname, suffix
    } = splitLink(href);

    const source = path.resolve(path.dirname(currentSource), pathname);

    const target = resolveAlias(source);

    const linkedTarget = sourceMap.get(target)
      ?? sourceMap.get(path.join(target, "index.md"))
      ?? sourceMap.get(path.join(target, "README.md"));

    if (!linkedTarget && token.legacy) {
      return raw;
    }

    const address = linkedTarget
      ? createSiteLink(currentTarget, linkedTarget, resolveFragment(suffix, pages?.get(linkedTarget)))
      : createRepositoryLink(project, target, image);

    if (!address) {
      return raw;
    }

    const url = linkedTarget ? address : address + suffix;

    if (!image && newTabLinks.has(source)) {
      return createNewTabLink(label, linkedTarget ? createRenderedPageLink(url) : url);
    }

    const description = title ? ` "${title.replaceAll("\"", "\\\"")}"` : "";

    return `${image ? "!" : ""}[${label}](${url}${description})`;
  }

  const {
    metadata, blocks, crlf
  } = page;

  const heading = document.heading && blocks.find(block => {
    return block.type === "heading" && block.depth === 1;
  });

  const body = blocks.map(block => {
    if (block === heading) {
      return block.raw.replace(/^# .+$/m, () => {
        return `# ${document.heading}`;
      });
    }

    return rewriteBlock(block, rewriteLink);
  }).join("");

  return metadata + (crlf ? body.replaceAll("\n", "\r\n") : body);
}

/**
 * 先校验全部输出路径再写入文件，保证引用后续文章的链接也能定位到目标页面。
 * @param {object} project 已解析的项目及其所有文件。
 * @returns {void} 无返回值。
 */
function copyProject(project) {
  const resolveAlias = createAliasResolver(project);

  const sourceMap = new Map();

  const pages = new Map();

  const targetPaths = new Set();

  const projectOutputRoot = path.resolve(outputRoot, project.id);

  const projectPublicOutputRoot = path.resolve(publicOutputRoot, project.id);

  for (const file of project.files) {
    const sourcePath = path.resolve(projectRoot, file.source);

    const targetPath = path.resolve(projectOutputRoot, file.target);

    if (!fs.existsSync(sourcePath)) {
      throw new Error(`项目“${project.text}”缺少文档源文件：${file.source}`);
    }

    if (!targetPath.startsWith(`${projectOutputRoot}${path.sep}`)) {
      throw new Error(`项目“${project.text}”的输出路径越界：${file.target}`);
    }

    if (targetPaths.has(targetPath)) {
      throw new Error(`项目“${project.text}”的输出路径重复：${file.target}`);
    }

    if (file.kind === "document") {
      pages.set(targetPath, parseProjectPage(fs.readFileSync(sourcePath, "utf8")));
    }

    sourceMap.set(sourcePath, targetPath);
    targetPaths.add(targetPath);
  }

  for (const file of project.files) {
    const sourcePath = path.resolve(projectRoot, file.source);

    const targetPath = path.resolve(projectOutputRoot, file.target);

    fs.mkdirSync(path.dirname(targetPath), {
      recursive: true
    });

    if (file.kind === "document") {
      registerDocument(sourcePath, targetPath);

      fs.writeFileSync(
          targetPath,
          rewriteMarkdown(pages.get(targetPath), file, project, sourceMap, {
            resolveAlias,
            pages
          })
      );

      continue;
    }

    // 保留 src 中的副本，供 Vite 处理 Markdown 的相对图片引用；同时复制到
    // public，使 JSON、PDF、压缩包等普通链接在生产构建中保留原文件名和路径。
    fs.copyFileSync(sourcePath, targetPath);

    const publicTargetPath = path.resolve(
        projectPublicOutputRoot,
        file.target
    );

    if (!publicTargetPath.startsWith(`${projectPublicOutputRoot}${path.sep}`)) {
      throw new Error(`项目“${project.text}”的静态资源输出路径越界：${file.target}`);
    }

    fs.mkdirSync(path.dirname(publicTargetPath), {
      recursive: true
    });
    fs.copyFileSync(sourcePath, publicTargetPath);
  }
}

/**
 * 复制所有自动发现的项目文档和资源。
 *
 * 扫描结果同时被 menu-project.ts 使用，所以 docsDir 中新增 Markdown 后，
 * 下一次构建会自动复制文件并出现对应菜单项。
 * @returns {void} 无返回值。
 */
export default function copyProjectDocs() {
  const resolvedProjects = resolveProjects(projectRoot, projects);

  // 清理迁移前的 /src/projects 附件，避免旧地址继续进入部署产物。
  fs.rmSync(legacyPublicOutputRoot, {
    recursive: true,
    force: true
  });

  const legacyPublicParent = path.dirname(legacyPublicOutputRoot);

  if (
    fs.existsSync(legacyPublicParent)
    && fs.readdirSync(legacyPublicParent).length === 0
  ) {
    fs.rmdirSync(legacyPublicParent);
  }

  // 这里只清理脚本自己维护的目录，不影响 favicon、logo 等手写 public 资源。
  // 每次完整重建可以避免源仓库删除附件后，public 中仍残留旧文件。
  fs.rmSync(publicOutputRoot, {
    recursive: true,
    force: true
  });

  for (const project of resolvedProjects) {
    copyProject(project);
  }
}

export {
  parseProjectPage, rewriteMarkdown
};
