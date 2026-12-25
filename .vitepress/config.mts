/**
 * 站点构建配置：集中设置路由、导航、搜索、Markdown 扩展与主题参数。
 * 文档目录和项目页面由构建脚本准备，改动菜单时应保持页面路径与生成内容一致。
 */
import type {
  DefaultTheme,
  UserConfig
} from "vitepress";
import {
  defineConfig
} from "vitepress";

import {
  copyFile
} from "node:fs/promises";
import path from "node:path";
import {
  fileURLToPath
} from "node:url";

import {
  tokenizeDocumentation
} from "./search.ts";
import {
  menuMicroTools,
  menuLearn,
  menuInterview,
  menuProject,
  menuExternalLink
} from "./menu/index.ts";
import {
  localSkillPlugin
} from "./markdown/local-skill.ts";
import {
  linkKindPlugin
} from "./markdown/link-kind.ts";
import {
  mermaidMarkdownPlugin
} from "./markdown/mermaid.ts";
import {
  createSourcePreviewPlugin
} from "./markdown/source-preview.ts";
import type {
  IMenuRules
} from "./menu/create-directory-menu.ts";

type TSiteThemeConfig = DefaultTheme.Config & {
  buildTime: string;
};

/**
 * 把非空分区写入主题导航和侧边栏，导航显示名称与文档中心保持一致。
 * @param menuRules 各分区菜单，缺失的目录对应 undefined。
 * @param nav 接收顶部入口的导航数组。
 * @param sidebar 按 activeMatch 保存各分区菜单的映射。
 * @returns {void} 无返回值。
 */
function applyMenuRules(
    menuRules: Array<IMenuRules | undefined>,
    nav: DefaultTheme.NavItem[],
    sidebar: DefaultTheme.SidebarMulti
): void {
  const labels: Record<string, string> = {
    "/micro-tools/": "工具与组件",
    "/learn/": "学习笔记",
    "/interview-files/": "面试资料",
    "/projects/": "项目实践"
  };

  for (const item of menuRules) {
    if (!item) {
      continue;
    }

    const {
      activeMatch
    } = item.nav;

    nav.push({
      ...item.nav,
      text: labels[activeMatch || ""] || item.nav.text
    });

    if (activeMatch) {
      sidebar[activeMatch] = item.menu;
    }
  }
}

/**
 * 初始化高亮器并组装站点配置。开发服务与生产构建均读取复制阶段生成的菜单快照。
 * @returns 包含主题、搜索、Markdown 扩展和发布钩子的 VitePress 配置。
 */
const config = async (): Promise<UserConfig<TSiteThemeConfig>> => {
  const sourcePreviewPlugin = await createSourcePreviewPlugin();

  const buildTime = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).format(new Date());

  // 菜单读取 copy:md 在复制完成后发布的快照，避免热更新读到重建中的 src。
  const dev = menuMicroTools();

  const learn = menuLearn();

  const project = menuProject();

  const interview = menuInterview();

  const externalLink = menuExternalLink();

  const nav: DefaultTheme.NavItem[] = [];

  const sidebar: DefaultTheme.SidebarMulti = {};

  applyMenuRules([
    dev,
    learn,
    project
  ], nav, sidebar);

  // 暂时隐藏顶部入口，保留直接访问文章及搜索结果时的侧边栏。
  if (interview?.nav.activeMatch) {
    sidebar[interview.nav.activeMatch] = interview.menu;
  }

  nav.push(
      {
        text: "文档中心",
        link: "/document-center/",
        activeMatch: "/document-center/"
      },
      {
        text: "工具箱",
        link: "/developer-tools/",
        activeMatch: "/developer-tools/"
      },
      externalLink
  );

  return defineConfig<TSiteThemeConfig>({
    lang: "zh-CN",
    title: "Micro Scaff",
    description: "Micro Scaff",

    // src 只是文档源码目录，不应出现在最终访问地址中。
    srcDir: "src",
    srcExclude: [
      "**/assets/**"
    ],

    /**
     * 随物体计数模型发布相同版本 MediaPipe 的许可证和第三方声明。
     * @param siteConfig 本次构建的站点配置。
     * @returns {Promise<void>} 两份声明写入产物后完成。
     */
    async buildEnd(siteConfig): Promise<void> {
      const visionDir = path.dirname(fileURLToPath(import.meta.resolve("@mediapipe/tasks-vision")));

      const modelsDir = path.join(siteConfig.outDir, "models");

      await Promise.all([
        copyFile(path.join(visionDir, "LICENSE"), path.join(modelsDir, "LICENSE.txt")),
        copyFile(path.join(visionDir, "NOTICE"), path.join(modelsDir, "NOTICE.txt"))
      ]);
    },
    vite: {

      // 工具页和主题在选图前就会加载。旧版手机内核遇到逻辑赋值等新语法会整页停止执行。
      build: {
        target: "es2019"
      },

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

    // 兼容历史 Markdown 中的原生 HTML 标签，避免 Vue 将其当作未注册组件。
    // 保留 packages 中的原文，不需要改写各篇笔记。
    vue: {
      template: {
        compilerOptions: {

          /**
           * 允许历史文档使用的原生 HTML 标签通过 Vue 模板编译。
           * @param tag 当前标签名。
           * @returns 是否跳过 Vue 组件解析。
           */
          isCustomElement: tag => {
            return tag === "font" || tag === "center";
          }
        }
      }
    },
    markdown: {
      codeCopyButton: {
        tooltipText: "复制代码",
        copiedText: "已复制"
      },

      // 兼容历史文档中的语言别名；无法确定语法的标记按纯文本显示。
      languageAlias: {
        tree: "txt",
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

      /**
       * 注册本机技能路径、图表、链接分类和附件预览扩展。图表只在浏览器中渲染，避免 SSR 访问 DOM。
       * @param markdown VitePress 初始化的 Markdown 渲染器。
       * @returns {void} 无返回值。
       */
      config: markdown => {
        markdown.use(localSkillPlugin);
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
          href: "/micro-scaff-mark.svg"
        }
      ],
      [
        "meta",
        {
          name: "theme-color",
          content: "#4F46E5"
        }
      ],
      [
        "meta",
        {
          property: "og:type",
          content: "website"
        }
      ],
      [
        "meta",
        {
          property: "og:site_name",
          content: "Micro Scaff"
        }
      ]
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
          miniSearch: {
            options: {
              tokenize: tokenizeDocumentation
            }
          },
          translations: {
            button: {
              buttonText: "搜索文档",
              buttonAriaLabel: "搜索文档标题和正文"
            },
            modal: {
              displayDetails: "显示正文摘要",
              resetButtonTitle: "清空搜索",
              backButtonTitle: "关闭搜索",
              noResultsText: "没有找到相关内容，请尝试其他关键词",
              footer: {
                selectText: "打开结果",
                selectKeyAriaLabel: "回车键",
                navigateText: "切换结果",
                navigateUpKeyAriaLabel: "向上键",
                navigateDownKeyAriaLabel: "向下键",
                closeText: "关闭搜索",
                closeKeyAriaLabel: "退出键"
              }
            }
          }
        }
      },
      logo: "/micro-scaff-mark.svg",
      nav,
      sidebar,
      socialLinks: [
        {
          icon: "github",
          link: "https://github.com/micro-scaff/"
        }
      ],
      footer: {
        message: "基于 MIT 许可发布",
        copyright: `© 2022-${new Date().getFullYear()}`
      },
      docFooter: {
        prev: "上一页",
        next: "下一页"
      },
      outline: {
        label: "页面导航",
        level: [
          2,
          3
        ]
      }
    }
  });
};

export default config;
