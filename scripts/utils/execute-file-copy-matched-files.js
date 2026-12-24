/** 按文件名或相对路径匹配普通文档和附件，同时登记可阅读的页面。 */
import fs from "node:fs";
import path from "node:path";

import {
  registerDocument
} from "./document-catalog.js";
import {
  matchFile,
  shouldIgnore
} from "./execute-file-copy-matchers.js";

/**
 * 统一为正斜线分隔的相对路径，供跨平台文件匹配与链接生成。
 * @param {string} filePath 系统文件路径。
 * @returns {string} 使用正斜线的路径。
 */
function normalizePath(filePath) {
  return filePath.replaceAll("\\", "/");
}

/**
 * 复制普通文件，不依赖 package.json，也不重命名文件。
 *
 * @param {string} entryDir 入口目录的绝对路径
 * @param {string} outputDir 输出目录的绝对路径
 * @param {string | RegExp | Array<string | RegExp> | undefined} file 文件匹配规则，会匹配文件名和相对路径
 * @param {Array<string | RegExp>} ignore 忽略规则列表，会匹配文件名和相对路径
 * @param {string | undefined} targetFileName 输出文件名，适用于单文件重命名
 * @returns {void} 无返回值。
 */
export function copyMatchedFiles(entryDir, outputDir, file, ignore, targetFileName) {

  /**
   * 按目录层级复制匹配项，进入子目录之前就排除忽略项。
   * @param {string} currentDir 当前遍历的源目录。
   * @returns {void} 无返回值。
   */
  function walk(currentDir) {
    const entries = fs.readdirSync(currentDir, {
      withFileTypes: true
    });

    for (const entry of entries) {
      const {
        name
      } = entry;

      const sourcePath = path.join(currentDir, name);

      const relativePath = normalizePath(path.relative(entryDir, sourcePath));

      // 使用目录项类型判断，避免跟随符号链接重复遍历或把源仓库外的文件发布到站点。
      if (shouldIgnore(name, ignore) || shouldIgnore(relativePath, ignore)) {
        continue;
      }

      if (entry.isDirectory()) {
        walk(sourcePath);

        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (file && !matchFile(name, relativePath, file)) {
        continue;
      }

      const targetRelativePath = targetFileName
        ? path.join(path.dirname(relativePath), targetFileName)
        : relativePath;

      const targetFilePath = path.join(outputDir, targetRelativePath);

      fs.mkdirSync(path.dirname(targetFilePath), {
        recursive: true
      });
      fs.copyFileSync(sourcePath, targetFilePath);
      registerDocument(sourcePath, targetFilePath);
    }
  }

  walk(entryDir);
}
