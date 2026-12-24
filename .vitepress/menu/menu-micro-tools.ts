/** 从最后一次完整复制的快照读取工具与组件菜单。 */
import type {
  IMenuRules
} from "./create-directory-menu.ts";
import type {
  IDirectorySnapshot
} from "./directory-snapshot.ts";
import directoryMenus from "../generated/directory-menus.json" with { type: "json" };

/**
 * 在重建 src 期间继续使用快照，避免临时的空目录覆盖已有菜单。
 * @returns 工具与组件的导航和侧栏，分区不存在时返回 undefined。
 */
export default function menuMicroTools(): IMenuRules | undefined {
  const snapshot: IDirectorySnapshot = directoryMenus;

  return snapshot.microTools;
}
