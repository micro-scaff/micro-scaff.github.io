/** 根据项目扫描结果生成嵌套的项目侧栏和导航。 */
import type {
  DefaultTheme
} from "vitepress";

import path from "node:path";

import projects from "../projects.ts";
import {
  resolveProjects
} from "../project-documents.ts";
import type {
  ResolvedProjectDocument,
  ResolvedProjectGroup
} from "../project-documents.ts";
import type {
  IMenuRules
} from "./create-directory-menu.ts";

/**
 * 将输出 Markdown 路径转换为 VitePress 路由。
 * 只把文件名正好为 index.md 的页面映射为目录，保留 myindex.md 之类的文件名。
 * @param projectId 项目路由标识。
 * @param target 相对于项目发布目录的 Markdown 路径。
 * @returns 以 /projects/ 开头的站内链接。
 */
function createDocumentLink(projectId: string, target: string): string {
  const route = target.replaceAll("\\", "/").replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, "");

  return `/projects/${projectId}/${route}`;
}

/**
 * 递归转换扫描器生成的目录树，并保留每一层的展开状态。
 * @param projectId 所属项目的路由标识。
 * @param item 扫描得到的单篇文档或目录。
 * @returns VitePress 侧栏可直接使用的节点。
 */
function createSidebarItem(
    projectId: string,
    item: ResolvedProjectDocument | ResolvedProjectGroup
): DefaultTheme.SidebarItem {
  if (item.kind === "document") {
    return {
      text: item.text,
      link: createDocumentLink(projectId, item.target)
    };
  }

  return {
    text: item.text,
    collapsed: item.collapsed,
    items: item.items.map(child => {
      return createSidebarItem(projectId, child);
    })
  };
}

/**
 * 项目菜单完全由 projects.ts 和真实文件目录生成。
 * @returns 导航入口和全部项目的侧栏，未配置项目时返回 undefined。
 */
export default function menuProject(): IMenuRules | undefined {
  const projectRoot = path.resolve(import.meta.dirname, "../..");

  const resolvedProjects = resolveProjects(projectRoot, projects);

  if (resolvedProjects.length === 0) {
    return undefined;
  }

  const menu = resolvedProjects.map(project => {
    return {
      text: project.text,
      collapsed: false,
      items: [
        createSidebarItem(project.id, project.entry),
        ...project.groups.map(group => {
          return createSidebarItem(project.id, group);
        })
      ]
    };
  });

  return {
    nav: {
      text: "项目",
      link: createDocumentLink(
          resolvedProjects[0].id,
          resolvedProjects[0].entry.target
      ),
      activeMatch: "/projects/"
    },
    menu
  };
}
