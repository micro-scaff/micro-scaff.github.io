/** 根据项目扫描结果生成嵌套的项目侧栏和导航。 */
import type {
  DefaultTheme
} from "vitepress";
import {
  ssrInterpolate as escapeHtml
} from "vue/server-renderer";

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

  const pathname = route.replaceAll(/[?#%]/g, char => {
    return encodeURIComponent(char);
  });

  // foo.ts.md 等文件去掉 .md 后会被主题误当作静态资源，显式使用构建后的页面后缀。
  const suffix = !pathname.endsWith("/") && path.posix.extname(pathname) ? ".html" : "";

  return `/projects/${projectId}/${pathname}${suffix}`;
}

/**
 * 按主题支持的层级生成目录。默认主题只渲染到第五层，超出部分保留路径作为标题前缀。
 * @param projectId 所属项目的路由标识。
 * @param items 同级的文档和目录。
 * @param depth 主题侧栏深度，项目本身是第零层。
 * @param prefix 超出层级限制时合并到页面标题的子目录路径。
 * @returns VitePress 侧栏可直接使用的节点列表。
 */
function createSidebarItems(
    projectId: string,
    items: Array<ResolvedProjectDocument | ResolvedProjectGroup>,
    depth = 1,
    prefix = ""
): DefaultTheme.SidebarItem[] {
  const labels = new Set<string>();

  return items.flatMap((item): DefaultTheme.SidebarItem[] => {

    // 默认主题用 v-html 显示标题并将标题作为同级节点的 key。
    const label = escapeHtml(item.text);

    let text = label;

    let serial = 1;

    while (labels.has(text)) {
      text = `${label}（${++serial}）`;
    }

    labels.add(text);

    if (item.kind === "document") {
      return [
        {
          text: prefix + text,
          link: createDocumentLink(projectId, item.target)
        }
      ];
    }

    if (depth >= 5) {
      return createSidebarItems(projectId, item.items, depth, `${prefix}${text} / `);
    }

    return [
      {
        text,
        collapsed: item.collapsed,
        items: createSidebarItems(projectId, item.items, depth + 1)
      }
    ];
  });
}

/**
 * 项目菜单完全由 projects.ts 和真实文件目录生成。
 * @param resolvedProjects 已解析的项目，默认按站点项目配置扫描。
 * @returns 导航入口和全部项目的侧栏，未配置项目时返回 undefined。
 */
export default function menuProject(resolvedProjects = resolveProjects(path.resolve(import.meta.dirname, "../.."), projects)): IMenuRules | undefined {
  if (resolvedProjects.length === 0) {
    return undefined;
  }

  const menu = resolvedProjects.map(project => {
    const text = escapeHtml(project.text);

    if (project.groups.length === 0) {
      return {
        text,
        link: createDocumentLink(project.id, project.entry.target)
      };
    }

    // 由主题在匹配当前路由后展开所属项目，其余项目初始折叠。
    return {
      text,
      collapsed: true,
      items: createSidebarItems(project.id, [
        project.entry,
        ...project.groups
      ])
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
