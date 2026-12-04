import type createDirectoryMenu from "./create-directory-menu.ts";
import directoryMenus from "../generated/directory-menus.json" with { type: "json" };

export default function menuInterview() {
  return directoryMenus.interview as Awaited<ReturnType<typeof createDirectoryMenu>>;
}
