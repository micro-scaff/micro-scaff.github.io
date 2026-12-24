/** 发现 npm 包并按实际包名生成站点页面，二级包保留父分类。 */
import fs from "node:fs";
import path from "node:path";

import {
  registerDocument
} from "./document-catalog.js";
import {
  packageJsonFileName,
  readmeFileName
} from "./execute-file-copy-constants.js";
import {
  matchPathSegments,
  shouldIgnore
} from "./execute-file-copy-matchers.js";

/**
 * 读取包名并去掉站内统一的作用域前缀。
 * @param {string} packageDir 包根目录。
 * @returns {string | undefined} 页面使用的包名，元数据或包名缺失时为空。
 */
function readPackageName(packageDir) {
  const packageJsonPath = path.join(packageDir, packageJsonFileName);

  if (!fs.existsSync(packageJsonPath)) {
    return undefined;
  }

  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));

  return packageJson.name?.replace(/^@mt-kit\//, "");
}

/**
 * 把作用域分隔符转成短横线，保证一个包只生成一个文件。
 * @param {string} packageName npm 包名。
 * @returns {string} 带 .md 扩展名的文件名。
 */
function createMarkdownFileName(packageName) {
  return `${packageName.replaceAll(/[\\/]+/g, "-")}.md`;
}

/**
 * 发布包的说明并登记源文件路径，便于从 Git 获取更新时间。
 * @param {string} readmePath 说明文件的绝对路径。
 * @param {string} outputDir 输出目录的绝对路径。
 * @param {string} packageName 已移除站内作用域的包名。
 * @param {string[]} outputSegments 需保留的上级分类。
 * @returns {void} 无返回值。
 */
function copyReadmeFile(readmePath, outputDir, packageName, outputSegments = []) {
  const content = fs.readFileSync(readmePath, "utf8");

  const targetFilePath = path.join(outputDir, ...outputSegments, createMarkdownFileName(packageName));

  fs.mkdirSync(path.dirname(targetFilePath), {
    recursive: true
  });
  fs.writeFileSync(targetFilePath, content);
  registerDocument(readmePath, targetFilePath);
}

/**
 * 收集同时提供 README 和 package.json 的一级及二级子目录。
 * @param {string} entryDir 入口目录的绝对路径。
 * @returns {Array<{dir: string, relativeSegments: string[]}>} 带分类路径的包目录。
 */
function collectPackageDirs(entryDir) {
  const packageDirs = [];

  /**
   * 逐级扫描包目录，忽略仓库元数据、安装依赖和符号链接。
   * @param {string} directory 当前层的绝对目录。
   * @param {string[]} segments 已遍历的相对目录片段。
   * @returns {void} 无返回值。
   */
  function visit(directory, segments) {
    const entries = fs.readdirSync(directory, {
      withFileTypes: true
    });

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === ".git" || entry.name === "node_modules") {
        continue;
      }

      const dir = path.join(directory, entry.name);

      const relativeSegments = [
        ...segments,
        entry.name
      ];

      if (fs.existsSync(path.join(dir, readmeFileName)) && fs.existsSync(path.join(dir, packageJsonFileName))) {
        packageDirs.push({
          dir,
          relativeSegments
        });
      }

      if (relativeSegments.length < 2) {
        visit(dir, relativeSegments);
      }
    }
  }

  visit(entryDir, []);

  return packageDirs;
}

/**
 * 复制入口目录自身的包说明，缺少包名时跳过。
 * @param {string} entryDir 入口目录的绝对路径。
 * @param {string} outputDir 输出目录的绝对路径。
 * @returns {void} 无返回值。
 */
export function copyEntryReadme(entryDir, outputDir) {
  const packageName = readPackageName(entryDir);

  if (!packageName) {
    return;
  }

  copyReadmeFile(path.join(entryDir, readmeFileName), outputDir, packageName);
}

/**
 * 对发现的包先应用忽略规则，再按分类和包名匹配可发布的说明。
 * @param {string} entryDir 入口目录的绝对路径。
 * @param {string} outputDir 输出目录的绝对路径。
 * @param {string | RegExp | Array<string | RegExp>} file 需要包含的分类或包名。
 * @param {Array<string | RegExp>} ignore 需要跳过的目录。
 * @returns {void} 无返回值。
 */
export function copyPackageReadmes(entryDir, outputDir, file, ignore = []) {
  for (const {
    dir,
    relativeSegments
  } of collectPackageDirs(entryDir)) {
    if (relativeSegments.some(segment => {
      return shouldIgnore(segment, ignore);
    })) {
      continue;
    }

    if (file && !matchPathSegments(relativeSegments, file)) {
      continue;
    }

    const packageName = readPackageName(dir);

    if (!packageName) {
      continue;
    }

    copyReadmeFile(
        path.join(dir, readmeFileName),
        outputDir,
        packageName,
        relativeSegments.slice(0, -1)
    );
  }
}
