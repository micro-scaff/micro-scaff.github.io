/** 将各项目文档和静态资源复制到站点，按目标页面地址重写正文链接。 */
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

  let pathname = match?.[1] ?? link;

  try {
    pathname = decodeURI(pathname);
  } catch {

    // 文件名可以包含单独的百分号，此时按字面路径查找，避免一条链接中断整个构建。
  }

  return {
    pathname,
    suffix: match?.[2] ?? ""
  };
}

/**
 * 当 Markdown 指向没有复制进站点的源码时，将相对路径转换为 GitHub 链接。
 * 文件使用 blob，目录使用 tree；仓库根目录直接返回仓库首页。
 * @param {object} project 目标项目及其仓库列表。
 * @param {string} sourcePath 被引用文件或目录的绝对路径。
 * @returns {string | undefined} 对应的 GitHub 地址，未匹配仓库时为空。
 */
function createRepositoryLink(project, sourcePath) {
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

  const type = fs.existsSync(sourcePath) && fs.statSync(sourcePath).isDirectory()
    ? "tree"
    : "blob";

  return encodeURI(`${repository.url}/${type}/${repository.branch}/${relativePath}`);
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

  if (!relativePath.startsWith(".")) {
    relativePath = `./${relativePath}`;
  }

  return `${encodeURI(relativePath)}${suffix}`;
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
  return href.
      replace(/(^|\/)index\.md(?=[?#]|$)/, "$1").
      replace(/\.md(?=[?#]|$)/, ".html");
}

/**
 * 重写复制后会失效的 Markdown 链接：
 * 1. 已扫描的文档和资源指向新的站点相对位置；
 * 2. linkAliases 处理旧文件名和目录入口；
 * 3. 未复制的仓库源码跳转到 GitHub；
 * 4. HTTP、mailto、锚点等外部链接保持不变。
 * @param {string} content 原始文档内容。
 * @param {object} document 当前页面及其标题、链接配置。
 * @param {object} project 归属项目的别名与仓库配置。
 * @param {Map<string, string>} sourceMap 源文件到发布文件的绝对路径映射。
 * @returns {string} 更新链接和标题后的 Markdown。
 */
function rewriteMarkdown(content, document, project, sourceMap) {
  const currentSource = path.resolve(projectRoot, document.source);

  const currentTarget = path.resolve(outputRoot, project.id, document.target);

  const aliases = new Map(Object.entries(project.linkAliases ?? {}).map(([
    source,
    target
  ]) => {
    return [
      path.resolve(projectRoot, source),
      path.resolve(projectRoot, target)
    ];
  }));

  const newTabLinks = new Set((document.newTabLinks ?? []).map(link => {
    const {
      pathname
    } = splitLink(link);

    return path.resolve(path.dirname(currentSource), pathname);
  }));

  const rewrittenContent = content.replaceAll(
      /(!?)\[([^\]]*)\]\(([^)]+)\)/g,
      (match, imagePrefix, label, link) => {
        const trimmedLink = link.trim();

        if (
          !trimmedLink
        || trimmedLink.startsWith("#")
        || (/^[a-z][a-z\d+.-]*:/i).test(trimmedLink)
        || trimmedLink.startsWith("//")
        ) {
          return match;
        }

        const {
          pathname, suffix
        } = splitLink(trimmedLink);

        const resolvedSource = path.resolve(path.dirname(currentSource), pathname);

        const aliasedSource = aliases.get(resolvedSource) ?? resolvedSource;

        const linkedTarget = sourceMap.get(aliasedSource);

        if (linkedTarget) {
          const siteLink = createSiteLink(currentTarget, linkedTarget, suffix);

          if (!imagePrefix && newTabLinks.has(resolvedSource)) {
            return createNewTabLink(label, createRenderedPageLink(siteLink));
          }

          return `${imagePrefix}[${label}](${siteLink})`;
        }

        const repositoryLink = createRepositoryLink(project, resolvedSource);

        if (repositoryLink) {
          const href = `${repositoryLink}${suffix}`;

          if (!imagePrefix && newTabLinks.has(resolvedSource)) {
            return createNewTabLink(label, href);
          }

          return `${imagePrefix}[${label}](${href})`;
        }

        return match;
      }
  );

  if (!document.heading) {
    return rewrittenContent;
  }

  return rewrittenContent.replace(/^# .+$/m, () => {
    return `# ${document.heading}`;
  });
}

/**
 * 先校验全部输出路径再写入文件，保证引用后续文章的链接也能定位到目标页面。
 * @param {object} project 已解析的项目及其所有文件。
 * @returns {void} 无返回值。
 */
function copyProject(project) {
  const sourceMap = new Map();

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
      const content = fs.readFileSync(sourcePath, "utf8");

      fs.writeFileSync(
          targetPath,
          rewriteMarkdown(content, file, project, sourceMap)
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
