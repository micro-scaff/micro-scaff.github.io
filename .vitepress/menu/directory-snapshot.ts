import fs from "node:fs";
import path from "node:path";
import createDirectoryMenu from "./create-directory-menu.ts";

export const directorySnapshotPath = path.resolve(import.meta.dirname, "../generated/directory-menus.json");

/**
 * 仅在文档全部复制完成后生成菜单，并通过 rename 一次性发布。
 * 配置静态导入此 JSON，Vite 会在它更新后重载配置，而不会缓存清空 src 时的空菜单。
 */
export async function writeDirectorySnapshot() {
  const [microTools, learn] = await Promise.all([
    createDirectoryMenu({ root: "src/micro-tools", text: "Micro Tools" }),
    createDirectoryMenu({ root: "src/learn", text: "Learn" })
  ]);
  const content = JSON.stringify({ microTools, learn }, null, 2) + "\n";
  fs.mkdirSync(path.dirname(directorySnapshotPath), { recursive: true });
  const temporaryPath = `${directorySnapshotPath}.tmp`;
  fs.writeFileSync(temporaryPath, content);
  fs.renameSync(temporaryPath, directorySnapshotPath);
}
