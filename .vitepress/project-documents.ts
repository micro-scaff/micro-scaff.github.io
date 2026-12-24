/** 扫描项目文档，生成复制脚本和菜单构建器共享的文件清单与侧栏目录树。 */
import fs from "node:fs";
import path from "node:path";

import type {
  ProjectConfig,
  ProjectEntryConfig,
  ProjectSectionConfig
} from "./projects.ts";

/** 扫描后供复制脚本和菜单生成器共同使用的文档节点。 */
interface IResolvedProjectDocument {
  kind: "document";
  text: string;
  source: string;
  target: string;
  heading?: string;
  newTabLinks?: string[];
  order: number;
}

/** 文件系统目录会转换为可递归嵌套的侧边栏分组。 */
interface IResolvedProjectGroup {
  kind: "group";
  text: string;
  collapsed?: boolean;
  order: number;
  items: Array<IResolvedProjectDocument | IResolvedProjectGroup>;
}

/** 非 Markdown 文件不会进入菜单，但需要复制并参与链接映射。 */
interface IResolvedProjectAsset {
  kind: "asset";
  source: string;
  target: string;
}

interface IResolvedProject {
  id: string;
  text: string;
  entry: IResolvedProjectDocument;
  groups: IResolvedProjectGroup[];
  files: Array<IResolvedProjectDocument | IResolvedProjectAsset>;
  repositories: ProjectConfig["repositories"];
  linkAliases?: ProjectConfig["linkAliases"];
}

interface IMarkdownMetadata {
  title?: string;
  order?: number;
  sidebar?: boolean;
}

const defaultOrder = Number.MAX_SAFE_INTEGER;

/**
 * 未配置 order 时优先使用数字前缀，常见入口名排在普通页面之前。
 * @param fileName 包含可选 .md 扩展名的文件名或目录名。
 * @returns 排序权重，数值越小越靠前。
 */
function createDefaultOrder(fileName: string): number {
  const name = fileName.replace(/\.md$/i, "").toLowerCase();

  const numericPrefix = name.match(/^(\d+)[._-]+/)?.[1];

  if (numericPrefix) {
    return Number(numericPrefix);
  }

  if (name === "readme" || name === "index") {
    return -20;
  }

  if (name === "overview") {
    return -10;
  }

  return defaultOrder;
}

/**
 * 将文件系统路径统一为复制脚本用于匹配文档和资源的相对路径格式。
 * @param filePath 当前操作系统上的路径。
 * @returns 使用正斜线分隔的路径。
 */
function normalizePath(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

/**
 * 读取简单 Frontmatter 字段，不额外引入 YAML 依赖。
 *
 * 文档可以使用：
 * ---
 * title: 菜单显示名称
 * order: 10
 * sidebar: false
 * ---
 *
 * 没有显式 title 时回退到正文中的一级标题。
 * @param content Markdown 全文，由项目菜单和文档目录共用相同的标题提取规则。
 * @returns 识别到的元数据和正文中的第一个一级标题。
 */
function parseMarkdownMetadata(content: string): IMarkdownMetadata & { heading?: string } {
  const frontmatterMatch = content.match(/^\u{FEFF}?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u);

  const metadata: IMarkdownMetadata = {};

  const lines = frontmatterMatch?.[1].split(/\r?\n/) ?? [];

  for (const line of lines) {
    const match = line.match(/^([a-z][\w-]*):(.*)$/i);

    if (!match) {
      continue;
    }

    const value = match[2].trim().replace(/^(["'])(.*)\1$/, "$2");

    if (match[1] === "title") {
      metadata.title = value;
    } else if (match[1] === "order" && value && Number.isFinite(Number(value))) {
      metadata.order = Number(value);
    } else if (match[1] === "sidebar") {
      metadata.sidebar = value !== "false";
    }
  }

  // 标题只匹配当前行。先去掉末尾空白，再处理 Markdown 可选的闭合符号，保留 C# 等名称。
  const body = content.slice(frontmatterMatch?.[0].length ?? 0);

  const titleLine = body.match(/^#[ \t](.*)$/m)?.[1].trim();

  const heading = titleLine?.replace(/[ \t]#+$/, "").trimEnd() || undefined;

  return {
    ...metadata,
    heading
  };
}

/**
 * 文档没有标题时，将文件名转换为菜单文案。
 * @param name 原始目录名或文件名，例如 01-guide.md。
 * @returns 不含排序前缀和扩展名的名称，目录首页统一称为“概览”。
 */
function createFallbackText(name: string): string {
  return name.
      replace(/\.md$/i, "").
      replace(/^\d+[._-]+/, "").
      replace(/^(README|index)$/i, "概览");
}

/**
 * 移除目录名和子文档标题的重复部分，让深层菜单保持紧凑。
 * @param text 子文档的原始标题。
 * @param directoryText 父目录的显示名称。
 * @returns 移除开头目录名和分隔符后的文案，结果为空时保留原标题。
 */
function stripDirectoryPrefix(text: string, directoryText: string): string {
  if (!text.startsWith(directoryText)) {
    return text;
  }

  const strippedText = text.
      slice(directoryText.length).
      replace(/^[-—_:：、\s]+/, "");

  return strippedText || text;
}

/**
 * 校验并解析显式配置的入口，确保菜单和复制任务指向同一源文件。
 * @param projectRoot 站点仓库根目录。
 * @param entry 包含源路径和发布路径的入口定义。
 * @returns 带有显示名称、路由目标和排序权重的文档节点。
 */
function resolveEntry(
    projectRoot: string,
    entry: ProjectEntryConfig
): IResolvedProjectDocument {
  const sourcePath = path.resolve(projectRoot, entry.source);

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`项目入口不存在：${entry.source}`);
  }

  const metadata = parseMarkdownMetadata(fs.readFileSync(sourcePath, "utf8"));

  return {
    kind: "document",
    text: entry.text
      ?? metadata.title
      ?? metadata.heading
      ?? createFallbackText(path.basename(entry.source)),
    source: normalizePath(entry.source),
    target: normalizePath(entry.target),
    heading: entry.heading,
    newTabLinks: entry.newTabLinks,
    order: metadata.order ?? createDefaultOrder(path.basename(entry.source))
  };
}

/**
 * 逐段匹配忽略项，防止忽略 foo 时误跳过同级目录 foobar。
 * @param relativePath 相对于当前分区根目录的路径。
 * @param ignore 当前分区配置的排除路径。
 * @returns 目标为忽略项或其后代时返回 true。
 */
function isIgnored(relativePath: string, ignore: string[]): boolean {
  const normalizedPath = normalizePath(relativePath);

  return ignore.some(item => {
    const normalizedIgnore = normalizePath(item).replace(/\/$/, "");

    return normalizedPath === normalizedIgnore
      || normalizedPath.startsWith(`${normalizedIgnore}/`);
  });
}

/**
 * 在当前层按权重排序，同权重按中文和数字顺序比较名称。
 * @param items 当前层新建的菜单节点，将被原地排序。
 * @returns {void} 无返回值。
 */
function sortMenuItems(items: Array<IResolvedProjectDocument | IResolvedProjectGroup>): void {
  items.sort((left, right) => {
    if (left.order !== right.order) {
      return left.order - right.order;
    }

    return left.text.localeCompare(right.text, "zh-CN", {
      numeric: true
    });
  });
}

interface ISectionScan {
  items: Array<IResolvedProjectDocument | IResolvedProjectGroup>;
  files: Array<IResolvedProjectDocument | IResolvedProjectAsset>;
}

/**
 * 扫描项目分区并分离菜单与文件清单。非页面文件需要复制，菜单隐藏的页面仍可被访问。
 * @param projectRoot 站点仓库根目录。
 * @param section 分区的源目录、目标目录、排序和过滤规则。
 * @returns 已排序的目录树和需要复制的全部文件。
 */
function scanSection(projectRoot: string, section: ProjectSectionConfig): ISectionScan {
  const {
    docsDir, targetDir
  } = section;

  if (!docsDir && !targetDir) {
    return {
      items: [],
      files: []
    };
  }

  if (!docsDir || !targetDir) {
    throw new Error(`项目分组“${section.text}”必须同时配置 docsDir 和 targetDir`);
  }

  const docsRoot = path.resolve(projectRoot, docsDir);

  if (!fs.existsSync(docsRoot)) {
    throw new Error(`项目文档目录不存在：${docsDir}`);
  }

  if (!fs.statSync(docsRoot).isDirectory()) {
    throw new Error(`项目文档路径不是目录：${docsDir}`);
  }

  const ignore = section.ignore ?? [];

  /**
   * 递归读取分区中的一层目录，附件保留原文件名，避免 README 被改名后下载路径失效。
   * @param currentDir 当前层的绝对路径。
   * @param relativeDir 当前层相对于分区根目录的路径，空字符串为根。
   * @returns 本层及子目录的可见菜单和文件清单。
   */
  const walk = (currentDir: string, relativeDir = ""): ISectionScan => {
    const items: Array<IResolvedProjectDocument | IResolvedProjectGroup> = [];

    const files: Array<IResolvedProjectDocument | IResolvedProjectAsset> = [];

    const entries = fs.readdirSync(currentDir, {
      withFileTypes: true
    });

    for (const entry of entries) {

      // assets 内允许 .agents/.codex 等隐藏目录，附件不进入文档菜单。
      const isAsset = relativeDir.split("/").includes("assets") || entry.name === "assets";

      if (entry.name.startsWith(".") && !isAsset) {
        continue;
      }

      const relativePath = normalizePath(path.join(relativeDir, entry.name));

      if (isIgnored(relativePath, ignore)) {
        continue;
      }

      const sourcePath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        const child = walk(sourcePath, relativePath);

        if (child.items.length > 0) {
          const groupText = createFallbackText(entry.name);

          const childItems = section.stripDirectoryPrefix === true
            ? child.items.map(item => {
              return (item.kind === "document"
                ? {
                  ...item,
                  text: stripDirectoryPrefix(item.text, groupText)
                }
                : item);
            })
            : child.items;

          items.push({
            kind: "group",
            text: groupText,

            // 自动发现的子目录默认展开，避免用户误以为目录内文档没有生成。
            // 如果后续需要按目录控制折叠状态，可以再从目录 README 的
            // frontmatter 读取 collapsed 字段，而无需修改菜单生成器。
            collapsed: false,
            order: createDefaultOrder(entry.name),
            items: childItems
          });
        }

        files.push(...child.files);

        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      const source = normalizePath(path.join(docsDir, relativePath));

      const targetName = !isAsset && (/^(?:README|index)\.md$/i).test(entry.name)
        ? "index.md"
        : entry.name;

      const target = normalizePath(path.join(
          targetDir,
          relativeDir,
          targetName
      ));

      if (isAsset || !entry.name.toLowerCase().endsWith(".md")) {
        files.push({
          kind: "asset",
          source,
          target
        });

        continue;
      }

      const metadata = parseMarkdownMetadata(fs.readFileSync(sourcePath, "utf8"));

      const useHeading = section.menuText !== "filename"
        || entry.name.toLowerCase() === "overview.md";

      const document: IResolvedProjectDocument = {
        kind: "document",
        text: useHeading
          ? metadata.title
            ?? metadata.heading
            ?? createFallbackText(entry.name)
          : createFallbackText(entry.name),
        source,
        target,
        order: metadata.order ?? createDefaultOrder(entry.name)
      };

      files.push(document);

      if (metadata.sidebar !== false) {
        items.push(document);
      }
    }

    sortMenuItems(items);

    return {
      items,
      files
    };
  };

  return walk(docsRoot);
}

/**
 * 解析全部项目。复制脚本和 VitePress 菜单必须共用此结果，防止出现
 * “文件已经复制但菜单没有更新”或“菜单链接指向不存在页面”的双份配置问题。
 * @param projectRoot 站点仓库根目录。
 * @param projects 按显示顺序排列的项目定义。
 * @returns 含项目入口、分区目录树、复制清单和链接映射的解析结果。
 */
export function resolveProjects(
    projectRoot: string,
    projects: ProjectConfig[]
): IResolvedProject[] {
  const projectIds = new Set<string>();

  return projects.map(project => {
    if (!(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).test(project.id)) {
      throw new Error(`项目 ID 必须使用小写字母、数字和连字符：${project.id}`);
    }

    if (projectIds.has(project.id)) {
      throw new Error(`项目 ID 重复：${project.id}`);
    }

    projectIds.add(project.id);

    const entry = resolveEntry(projectRoot, project.entry);

    const files: Array<IResolvedProjectDocument | IResolvedProjectAsset> = [
      entry
    ];

    const groups = project.sections.map(section => {
      const scanned = scanSection(projectRoot, section);

      const sectionItems: Array<IResolvedProjectDocument | IResolvedProjectGroup> = [];

      if (section.entry) {
        const sectionEntry = resolveEntry(projectRoot, section.entry);

        sectionItems.push(sectionEntry);
        files.push(sectionEntry);
      }

      sectionItems.push(...scanned.items);
      files.push(...scanned.files);

      return {
        kind: "group" as const,
        text: section.text,
        collapsed: section.collapsed,
        order: defaultOrder,
        items: sectionItems
      };
    });

    return {
      id: project.id,
      text: project.text,
      entry,
      groups,
      files,
      repositories: project.repositories,
      linkAliases: project.linkAliases
    };
  });
}

export type {
  IResolvedProjectDocument as ResolvedProjectDocument,
  IResolvedProjectGroup as ResolvedProjectGroup,
  IResolvedProjectAsset as ResolvedProjectAsset,
  IResolvedProject as ResolvedProject
};

export { parseMarkdownMetadata };
