/**
 * 构建期文档目录生成：汇总文章元数据，供首页、文档中心和阅读辅助功能共用。
 * 生成结果属于派生数据；维护时修改采集规则与来源，避免手动编辑生成文件。
 */
import {
  marked
} from "marked";

import fs from "node:fs";
import path from "node:path";
import {
  execFileSync
} from "node:child_process";

import {
  normalizeDocumentUrl
} from "../../.vitepress/document-paths.ts";
import {
  isVisibleDocument
} from "../../.vitepress/document-visibility.ts";
import {
  parseMarkdownMetadata
} from "../../.vitepress/project-documents.ts";
import projects from "../../.vitepress/projects.ts";

const sources = new Map();

/**
 * 登记可阅读页面及其源文件，排除仅作为下载内容发布的 Markdown 附件。
 * @param {string} source 记录提交历史的源文件。
 * @param {string} target 构建时复制到 src 的目标路径。
 * @returns {void} 无返回值。
 */
function registerDocument(source, target) {
  if (target.endsWith(".md") && !target.split(path.sep).includes("assets")) {
    sources.set(target, source);
  }
}

/**
 * 标题不可用时，移除文件名中的排序前缀和扩展名。
 * @param {string} value Markdown 文件名。
 * @returns {string} 用于索引显示的名称。
 */
const displayName = value => {
  return value.replace(/^\d+[._-]+/, "").replace(/\.md$/i, "");
};

/**
 * 逐段编码真实文件名，并区分目录首页和普通页面。
 * @param {string} relative 相对 src 的正斜线路径。
 * @returns {string} 路由和搜索结果共用的站内访问地址。
 */
const route = relative => {
  return `/${ relative.split("/").map(segment => {
    return encodeURIComponent(segment).replaceAll(/[!'()*]/g, char => {
      return `%${ char.codePointAt(0).toString(16).toUpperCase()}`;
    });
  }).join("/").replace(/(^|\/)index\.md$/i, "$1").replace(/\.md$/, ".html")}`;
};

/**
 * 复用项目菜单元数据解析逻辑，按标题字段、一级标题、文件名依次回退。
 * @param {string} content Markdown 全文。
 * @param {string} fallback 缺少标题时使用的文件名。
 * @returns {string} 不含常见格式标记的标题。
 */
function readTitle(content, fallback) {
  const {
    title, heading
  } = parseMarkdownMetadata(content);

  // 以章节编号开头的一级标题通常是正文的第一节，优先用文件名标识整篇文章。
  const isSection = (/^(?:[一二三四五六七八九十]+|\d+)[、.)．]/).test(heading ?? "");

  const name = title || (heading && !isSection ? heading : displayName(fallback));

  return name.replaceAll(/[`*_]/g, "");
}

/**
 * 剔除文档头、示例代码和隐藏内容，避免将代码中的伪链接加入关联阅读。
 * @param {string} content Markdown 全文。
 * @returns {string} 用于统计和提取链接的正文。
 */
function stripNonReadingBlocks(content) {
  const source = content.replace(/^\u{FEFF}?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u, "");

  let fence = null;

  const lines = [];

  for (const line of source.split(/\r?\n/)) {

    // 引用中的围栏同样有效，结束标记必须与开头同类且长度足够。
    const text = line.replace(/^\s*(?:>\s*)+/, "");

    const marker = text.trimStart().match(/^(?:`{3,}|~{3,})/)?.[0];

    const info = marker ? text.trimStart().slice(marker.length).trim() : "";

    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length && !info) {
        fence = null;
      }

      continue;
    }

    if (marker && (marker[0] === "~" || !info.includes("`"))) {
      fence = marker;

      continue;
    }

    // 空行之后的四空格或制表符缩进代表独立的代码块。
    if ((/^(?:\t| {4})\S/).test(text) && (lines.length === 0 || !lines.at(-1)?.trim())) {
      continue;
    }

    lines.push(text);
  }

  return lines.join("\n").
      replaceAll(/<!--[\s\S]*?-->/g, "").
      replaceAll(/<(script|style|pre)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
}

/**
 * 按每分钟 350 个汉字、220 个其他语言单词分别估算，合并后向上取整。
 * @param {string} content Markdown 全文。
 * @returns {number} 阅读分钟数，至少为 1。
 */
function estimateReadingMinutes(content) {
  const text = stripNonReadingBlocks(content).
      replaceAll(/!\[[^\]\n]*\]\([^\n]*?\)/g, "").
      replaceAll(/\[([^\]\n]+)\]\([^\n]*?\)/g, "$1").
      replaceAll(/^\s*\[[^\]\n]+\]:[^\n]*$/gm, "").
      replaceAll(/https?:\/\/[^\s<>]+/g, "").
      replaceAll(/<[^>]*>/g, "").
      replaceAll(/^\s*:::[^\n]*$/gm, "");

  const hanCount = (text.match(/\p{Script=Han}/gu) || []).length;

  const alphabeticWords = (text.replaceAll(/\p{Script=Han}/gu, " ").match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;

  return Math.max(1, Math.ceil(hanCount / 350 + alphabeticWords / 220));
}

/**
 * 以当前文档为基址解析正文链接，只保留目录内其他文章并按首次出现顺序去重。
 * @param {string} content Markdown 全文。
 * @param {string} fromUrl 当前文章的站内 URL。
 * @param {Map<string,string>} documentByKey 归一化地址与发布地址的对应表。
 * @returns {string[]} 可直接访问的关联文章地址。
 */
function extractRelatedUrls(content, fromUrl, documentByKey) {
  const tokens = marked.lexer(stripNonReadingBlocks(content));

  const linkedDocuments = new Set();

  // Markdown 解析器能识别地址内的成对括号、空格和引用式链接，避免截断中文文件名。
  // 项目中指定新窗口打开的站内链接由复制脚本输出成原生 a 标签，也要参与关联。
  marked.walkTokens(tokens, token => {
    const href = token.type === "link" ? token.href
      : token.type === "html" && token.text.match(/^<a\s+href="([^"]+)"/i)?.[1];

    if (!href || href.startsWith("#")) {
      return;
    }

    try {
      const url = new URL(href, `https://micro-scaff.github.io${fromUrl}`);

      if (url.origin !== "https://micro-scaff.github.io") {
        return;
      }

      const target = documentByKey.get(normalizeDocumentUrl(url.pathname));

      if (target && target !== fromUrl) {
        linkedDocuments.add(target);
      }
    } catch { /* 忽略无法按 URL 解析的链接。 */ }
  });

  return [
    ...linkedDocuments
  ];
}

/**
 * 从源仓库的提交历史获取文章更新时间，生成首页摘要和完整文档目录。
 * @param {string} projectRoot 站点根目录的绝对路径。
 * @returns {void} 无返回值。
 */
function writeDocumentCatalog(projectRoot) {
  const root = path.join(projectRoot, "src");

  const labels = {
    learn: "学习笔记",
    "micro-tools": "工具与组件",
    projects: "项目实践",
    "interview-files": "面试资料"
  };

  const contentsByUrl = new Map();

  // 仅在构建时读取项目配置。页面保留既有分区字段，额外展示项目名以区分同名文档。
  const projectNames = new Map(projects.map(project => {
    return [
      project.id,
      project.text
    ];
  }));

  const documents = [
    ...sources
  ].map(([
    target,
    source
  ]) => {
    const relative = path.relative(root, target).split(path.sep).join("/");

    const [
      section,
      projectId
    ] = relative.split("/", 2);

    const content = fs.readFileSync(target, "utf8");

    let updated = null;

    try {
      updated = execFileSync("git", [
        "-C",
        path.dirname(source),
        "log",
        "-1",
        "--format=%cI",
        "--",
        path.basename(source)
      ], {
        encoding: "utf8",
        stdio: [
          "ignore",
          "pipe",
          "ignore"
        ]
      }).trim() || null;
    } catch { /* 未纳入 Git 的源文件没有可靠的更新时间。 */ }

    const url = route(relative);

    contentsByUrl.set(url, content);

    return {
      relative,
      title: readTitle(content, path.basename(target)),
      url,
      section: labels[section] || "文档",
      projectName: section === "projects" ? projectNames.get(projectId) : undefined,
      updated,
      readingMinutes: estimateReadingMinutes(content)
    };
  }).toSorted((a, b) => {
    return a.relative.localeCompare(b.relative, "zh-CN");
  });

  const documentByKey = new Map(documents.map(doc => {
    return [
      normalizeDocumentUrl(doc.url),
      doc.url
    ];
  }));

  for (const doc of documents) {
    doc.relatedUrls = extractRelatedUrls(contentsByUrl.get(doc.url), doc.url, documentByKey);
  }

  const featuredPaths = [
    "learn/Agent 智能体.md",
    "learn/Webpack.md",
    "projects/flow-talk/server/docs/部署指南.md"
  ];

  const visibleDocuments = documents.filter(isVisibleDocument);

  const featured = featuredPaths.map(relative => {
    return visibleDocuments.find(doc => {
      return doc.relative === relative;
    });
  }).filter(Boolean);

  const recent = visibleDocuments.filter(doc => {
    return doc.updated;
  }).toSorted((a, b) => {
    return Date.parse(b.updated) - Date.parse(a.updated) || a.relative.localeCompare(b.relative, "zh-CN");
  }).slice(0, 6);

  fs.mkdirSync(path.join(projectRoot, ".vitepress/generated"), {
    recursive: true
  });
  fs.writeFileSync(path.join(projectRoot, ".vitepress/generated/homepage.json"), `${JSON.stringify({
    featured,
    recent
  }, null, 2) }\n`);
  fs.writeFileSync(path.join(projectRoot, ".vitepress/generated/documents.json"), `${JSON.stringify({
    documents
  }, null, 2) }\n`);
}

export {
  registerDocument, estimateReadingMinutes, writeDocumentCatalog
};
