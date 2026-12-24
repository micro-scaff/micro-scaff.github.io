/**
 * 复制配置说明：
 *
 * outDir:
 * - 输出目录，相对项目根目录。
 *
 * entry:
 * - 源目录，相对项目根目录。
 *
 * copyFiles:
 * - 不传或 false：使用包 README 模式。
 *   只复制包目录中的 README.md，并使用 package.json.name 生成输出文件名。
 *   如果包目录在二级目录下，会保留父目录，例如 packages-dev/eslint-config -> packages-dev/eslint-config.md。
 * - true：使用普通文件模式。
 *   不读取 package.json，不重命名文件，直接按原文件名复制，并保留相对目录结构。
 *
 * file:
 * - 包 README 模式：匹配一级或二级包目录名，例如 /^packages-/。
 * - 普通文件模式：同时匹配文件名和相对 entry 的路径。
 *   例如 /\.md$/ 匹配所有 markdown 文件，/^images\// 匹配 images 目录下的所有文件。
 * - 支持 string、RegExp、Array<string | RegExp>。
 *
 * ignore:
 * - 忽略规则，优先级高于 file。
 * - 普通文件模式下同样会匹配文件名和相对路径。
 *
 * targetFileName:
 * - 普通文件模式下可选，用于把单个复制文件输出为指定文件名。
 */
import fs from "node:fs";
import path from "node:path";

import {
  writeDocumentCatalog
} from "./utils/document-catalog.js";
import executeFileCopy from "./utils/execute-file-copy.js";
import {
  projectRoot
} from "./utils/execute-file-copy-constants.js";
import copyProjectDocs from "./copy-project-docs.js";

const copyConfigs = [
  {
    outDir: "src/micro-tools",
    entry: "packages/micro-tools",
    ignore: [
      "packages-demo",
      "packages-docs"
    ],
    file: /^packages-/
  },
  {
    outDir: "src/learn",
    entry: "packages/learn",
    copyFiles: true,
    file: [
      /\.md$/,
      /^images\//,
      /(?:^|\/)assets\//
    ]
  },
  {
    outDir: "src/interview-files",
    entry: "packages/interview-files",
    copyFiles: true,
    file: [
      /\.md$/,
      /(?:^|\/)assets\//
    ]
  }
];

executeFileCopy(copyConfigs);
copyProjectDocs();

// 首页源码保留在仓库根目录，copy:md 清空并重建 src 后再复制到内容根目录。
fs.copyFileSync(
    path.join(projectRoot, "index.md"),
    path.join(projectRoot, "src/index.md")
);

// 站点独立功能页同样从仓库内的持久源码复制，不写入 packages。
for (const page of [
  "document-center",
  "developer-tools"
]) {
  const output = path.join(projectRoot, "src", page);

  fs.mkdirSync(output, {
    recursive: true
  });
  fs.copyFileSync(path.join(projectRoot, "pages", page, "index.md"), path.join(output, "index.md"));
}

// assets 全部作为静态附件发布（包含 .agents 等隐藏子目录）。
// 与 src 保留同一相对结构，预览、下载和媒体播放共用稳定 URL。
// 每次重建先清理，避免已删除的附件继续被发布。
// 目录 ZIP 由预览插件按引用生成；重建前清理旧版本归档。
fs.rmSync(path.join(projectRoot, "public/attachment-archives"), {
  recursive: true,
  force: true
});
const attachmentsRoot = path.join(projectRoot, "public/attachments");

fs.rmSync(attachmentsRoot, {
  recursive: true,
  force: true
});

/**
 * 递归定位附件根目录并完整复制，保留隐藏文件及与文章相同的相对路径。
 * @param {string} directory 本次扫描的生成目录绝对路径。
 * @returns {void} 无返回值。
 */
function copyAttachments(directory) {
  const entries = fs.readdirSync(directory, {
    withFileTypes: true
  });

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }

    const source = path.join(directory, entry.name);

    if (entry.name === "assets") {
      const target = path.join(attachmentsRoot, path.relative(path.join(projectRoot, "src"), source));

      fs.mkdirSync(path.dirname(target), {
        recursive: true
      });
      fs.cpSync(source, target, {
        recursive: true
      });
    } else {
      copyAttachments(source);
    }
  }
}

copyAttachments(path.join(projectRoot, "src"));

// 最后更新菜单快照：开发服务只会读取完整目录，并在此文件更新后重载配置。
const {
  writeDirectorySnapshot
} = await import("../.vitepress/menu/directory-snapshot.ts");

writeDocumentCatalog(projectRoot);
await writeDirectorySnapshot();
