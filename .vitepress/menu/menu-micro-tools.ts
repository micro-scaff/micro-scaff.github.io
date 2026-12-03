import type createDirectoryMenu from "./create-directory-menu.ts";
import directoryMenus from "../generated/directory-menus.json" with { type: "json" };

// 读取复制完成后发布的快照，避免在 src 重建期间生成空菜单。
export default function menuMicroTools() {
  return directoryMenus.microTools as Awaited<ReturnType<typeof createDirectoryMenu>>;
}
