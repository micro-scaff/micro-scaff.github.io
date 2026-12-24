/** 在文档复制完成后，生成构建配置使用的目录快照。 */
import fs from "node:fs";
import path from "node:path";

import createDirectoryMenu from "./create-directory-menu.ts";
import type {
  IMenuRules
} from "./create-directory-menu.ts";

/** 空分区的 undefined 会被 JSON.stringify 省略，读取快照时必须允许任一分区缺失。 */
interface IDirectorySnapshot {
  microTools?: IMenuRules;
  learn?: IMenuRules;
  interview?: IMenuRules;
}

export const directorySnapshotPath = path.resolve(import.meta.dirname, "../generated/directory-menus.json");

/**
 * 仅在文档全部复制完成后生成菜单，并通过 rename 一次性发布。
 * 配置静态导入此 JSON，Vite 会在它更新后重载配置，而不会缓存清空 src 时的空菜单。
 * @returns {Promise<void>} 所有分区快照替换完成时结束。
 */
export async function writeDirectorySnapshot(): Promise<void> {
  const [
    microTools,
    learn,
    interview
  ] = await Promise.all([
    createDirectoryMenu({
      root: "src/micro-tools",
      text: "Micro Tools"
    }),
    createDirectoryMenu({
      root: "src/learn",
      text: "Learn"
    }),
    createDirectoryMenu({
      root: "src/interview-files",
      text: "面试资料"
    })
  ]);

  const snapshot: IDirectorySnapshot = {
    microTools,
    learn,
    interview
  };

  const content = `${JSON.stringify(snapshot, null, 2)}\n`;

  fs.mkdirSync(path.dirname(directorySnapshotPath), {
    recursive: true
  });
  const temporaryPath = `${directorySnapshotPath}.tmp`;

  fs.writeFileSync(temporaryPath, content);
  fs.renameSync(temporaryPath, directorySnapshotPath);
}

export type { IDirectorySnapshot };
