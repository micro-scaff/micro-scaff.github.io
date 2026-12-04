import type {
  DefaultTheme,
  UserConfig
} from "vitepress";
import { defineConfig } from "vitepress";
import path from "node:path";
import { tokenizeDocumentation } from "./search.ts";

import {
  menuMicroTools,
  menuLearn,
  menuInterview,
  menuProject,
  menuExternalLink
} from "./menu/index.ts";
import { linkKindPlugin } from "./markdown/link-kind.ts";
import { mermaidMarkdownPlugin } from "./markdown/mermaid.ts";
import { createSourcePreviewPlugin } from "./markdown/source-preview.ts";

type MenuRules = {
  nav: DefaultTheme.NavItemWithLink;
  menu: DefaultTheme.SidebarItem[];
};

type ThemeConfig = DefaultTheme.Config & {
  buildTime: string;
};

function applyMenuRules(
  menuRules: Array<MenuRules | undefined>,
  nav: DefaultTheme.NavItem[],
  sidebar: DefaultTheme.SidebarMulti
): void {
  menuRules.forEach(item => {
    if (!item) {
      return;
    }

    const activeMatch = item.nav.activeMatch;

    nav.push(item.nav);

    if (activeMatch) {
      sidebar[activeMatch] = item.menu;
    }
  });
}

// https://vitepress.dev/reference/site-config
const config = async (): Promise<UserConfig<ThemeConfig>> => {
  const sourcePreviewPlugin = await createSourcePreviewPlugin();
  const buildTime = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date());
  // 菜单读取 copy:md 在复制完成后发布的快照，避免热更新读到重建中的 src。
  const dev = await menuMicroTools();
  const learn = await menuLearn();
  const project = menuProject();
  const interview = menuInterview();
  const externalLink = menuExternalLink();

  const nav: DefaultTheme.NavItem[] = [];
  const sidebar: DefaultTheme.SidebarMulti = {};

  applyMenuRules([
    dev,
    learn,
    interview,
    project
  ], nav, sidebar);

  nav.push(externalLink);

  return defineConfig<ThemeConfig>({
    lang: "zh-CN",
    title: "Micro Scaff",
    description: "Micro Scaff",
    // src 只是文档源码目录，不应出现在最终访问地址中。
    srcDir: "src",
    srcExclude: ["**/assets/**"],
    vite: {
      // srcDir 会改变 VitePress 默认的 public 查找位置，这里继续使用仓库根目录的 public。
      publicDir: "../public",
      resolve: {
        alias: {
          "@docs-config": path.resolve(import.meta.dirname)
        }
      }
    },
    ignoreDeadLinks: [
      "./LICENSE",
      "./index",
      /^http:\/\/localhost(?::\d+)?/
    ],
    markdown: {
      // 兼容历史文档中的语言别名；无法确定语法的标记按纯文本显示。
      languageAlias: {
        vu: "vue",
        "xml-dtd": "xml",
        conf: "ini",
        react: "jsx",
        ets: "typescript",
        ba: "bash",
        mysql: "sql",
        eetc: "txt",
        etc: "txt",
        url: "txt",
        ".stylelintignore": "txt",
        ".prettierignore": "txt"
      },
      // 将 ```mermaid 代码块转换为页面内局部引入的 MermaidDiagram 组件。
      // 具体渲染放在浏览器端执行，避免 Mermaid 访问 DOM 时破坏 SSR 构建。
      config: markdown => {
        markdown.use(mermaidMarkdownPlugin);
        markdown.use(linkKindPlugin);
        markdown.use(sourcePreviewPlugin);
      }
    },
    head: [
      [
        "link",
        {
          rel: "icon",
          type: "image/svg+xml",
          href: "/favicon.svg",
        },
      ],
      [
        "meta",
        {
          name: "theme-color",
          content: "#26a8f2",
        },
      ],
      [
        "meta",
        {
          property: "og:type",
          content: "website",
        },
      ],
      [
        "meta",
        {
          property: "og:site_name",
          content: "Micro Tools",
        },
      ],
    ],
    themeConfig: {
      buildTime,
      sidebarMenuLabel: "文档菜单",
      returnToTopLabel: "返回顶部",
      navMenuLabel: "主导航",
      mobileMenuLabel: "打开主菜单",
      extraMenuLabel: "更多选项",
      skipToContentLabel: "跳转到正文",
      darkModeSwitchLabel: "外观主题",
      lightModeSwitchTitle: "切换到浅色主题",
      darkModeSwitchTitle: "切换到深色主题",
      langMenuLabel: "切换语言",
      notFound: {
        title: "页面不存在",
        quote: "这个页面可能已移动，请返回首页或使用搜索查找文档。",
        linkLabel: "返回首页",
        linkText: "返回首页"
      },
      search: {
        provider: "local",
        options: {
          detailedView: true,
          miniSearch: { options: { tokenize: tokenizeDocumentation } },
          translations: {
            button: { buttonText: "搜索文档", buttonAriaLabel: "搜索文档标题和正文" },
            modal: {
              displayDetails: "显示正文摘要",
              resetButtonTitle: "清空搜索",
              backButtonTitle: "关闭搜索",
              noResultsText: "没有找到相关内容，请尝试其他关键词",
              footer: {
                selectText: "打开结果", selectKeyAriaLabel: "回车键",
                navigateText: "切换结果", navigateUpKeyAriaLabel: "向上键",
                navigateDownKeyAriaLabel: "向下键", closeText: "关闭搜索", closeKeyAriaLabel: "退出键"
              }
            }
          }
        }
      },
      logo: "/favicon.svg",
      nav,
      sidebar,
      socialLinks: [
        {
          icon: "github",
          link: "https://github.com/micro-scaff/",
        },
        {
          icon: "juejin",
          link: "https://juejin.im/user/3465273327490062/posts",
        },
        {
          icon: "npm",
          link: "https://www.npmjs.com/~not-have-warehouse",
        },
        {
          icon: "csdn",
          link: "https://blog.csdn.net/qq_45669178",
        },
        {
          icon: {
            svg: '<svg role="img" viewBox="0 0 24 24"><path d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.636H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z"/></svg>',
          },
          link: "mailto:2233792530@qq.com",
        },
        {
          icon: {
            svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
          },
          link: "https://github.com/Not-have/demo/",
          ariaLabel: "学习 Demo",
        },
      ],
      footer: {
        message: "基于 MIT 许可发布",
        copyright: `© 2022-${new Date().getFullYear()}`,
      },
      docFooter: {
        prev: "上一页",
        next: "下一页",
      },
      outline: {
        label: "页面导航",
        level: [2, 3],
      },
    },
  });
};

export default config;
