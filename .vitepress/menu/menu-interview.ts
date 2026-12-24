/** 从最后一次完整复制的快照读取面试资料菜单。 */
import type {
  IMenuRules
} from "./create-directory-menu.ts";
import type {
  IDirectorySnapshot
} from "./directory-snapshot.ts";
import directoryMenus from "../generated/directory-menus.json" with { type: "json" };

/**
 * 在重建 src 期间继续使用快照，避免临时的空目录覆盖已有菜单。
 * @returns 面试资料的导航和侧栏，分区不存在时返回 undefined。
 */
export default function menuInterview(): IMenuRules | undefined {
  const snapshot: IDirectorySnapshot = directoryMenus;

  return snapshot.interview;
}
