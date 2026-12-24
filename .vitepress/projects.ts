/**
 * 项目文档的数据源配置。
 *
 * 这里只配置“无法从文件系统可靠推断”的项目级信息，例如：
 * - 多个仓库属于哪个项目；
 * - 哪个 README 是项目主入口；
 * - 每个仓库在侧边栏中的显示名称；
 * - 源码链接应该跳转到哪个 GitHub 仓库。
 *
 * docsDir 下的 Markdown、JSON、图片等文件不需要逐个登记。构建时会递归读取，
 * Markdown 自动进入侧边栏，其它文件作为静态资源原样复制。
 *
 * Markdown 菜单元数据约定：
 * - 默认使用第一个 `# 一级标题` 作为菜单文案；
 * - frontmatter `title` 可以覆盖菜单文案；
 * - frontmatter `order` 可以控制同级顺序；
 * - frontmatter `sidebar: false` 可以复制页面但不显示在菜单；
 * - 子目录自动变成嵌套菜单，目录名可用 `01-名称` 的前缀排序。
 */

interface IProjectRepositoryConfig {

  /** 仓库在本站根目录下的位置，用于识别 Markdown 中的源码链接。 */
  root: string;

  /** 仓库浏览地址，不要以斜杠结尾。 */
  url: string;

  /** 生成 GitHub blob/tree 链接时使用的分支。 */
  branch: string;
}

interface IProjectEntryConfig {

  /** 侧边栏文案；不传时依次读取 frontmatter title、一级标题和文件名。 */
  text?: string;

  /** 可选：复制时替换文档的第一个一级标题，不修改 packages 中的源文件。 */
  heading?: string;

  /** Markdown 源文件，相对站点仓库根目录。 */
  source: string;

  /** 输出位置，相对 src/projects/<project-id>。目录首页建议命名为 index.md。 */
  target: string;

  /**
   * 当前 Markdown 中需要在新标签页打开的相对链接。
   * 路径以当前 source 文件所在目录为基准，必须与源 Markdown 中的地址一致。
   */
  newTabLinks?: string[];
}

interface IProjectSectionConfig {

  /** 侧边栏分组名称，例如“Web 客户端”或“服务端”。 */
  text: string;

  /** 文档源目录；会递归读取。只需要入口页时可以省略。 */
  docsDir?: string;

  /** docsDir 的输出目录，相对 src/projects/<project-id>。 */
  targetDir?: string;

  /** 分组入口，例如服务端仓库根目录下的 README.md。 */
  entry?: IProjectEntryConfig;

  /** 多个独立页面按配置顺序紧接 entry 展示，之后再放自动发现的目录。 */
  entries?: IProjectEntryConfig[];

  /** 是否默认折叠该分组。 */
  collapsed?: boolean;

  /**
   * 自动发现的 Markdown 使用哪个菜单名称：
   * - heading：优先使用 frontmatter title 或一级标题；
   * - filename：使用文件名，适合标题较长、侧边栏空间有限的项目。
   * OVERVIEW.md 无论选择哪种方式都会优先使用正文标题。
   */
  menuText?: "heading" | "filename";

  /**
   * 是否移除子文档名称中重复的目录前缀。
   * 默认关闭，确保菜单忠实使用文件名；显式设为 true 时，
   * “数据库/数据库表关系.md”会显示为“表关系”。
   */
  stripDirectoryPrefix?: boolean;

  /**
   * 相对 docsDir 的忽略路径。目录会连同内部文件一起忽略。
   * 示例：["drafts", "internal/方案.md"]。
   */
  ignore?: string[];
}

interface IProjectConfig {

  /** 路由 ID，只允许小写字母、数字和连字符。 */
  id: string;

  /** 项目在侧边栏中的名称。 */
  text: string;

  /** 项目主入口。流言聚合主仓库与两端文档，入口始终使用主仓库 README。 */
  entry: IProjectEntryConfig;

  /** 一个项目可以聚合任意数量的仓库或文档目录。 */
  sections: IProjectSectionConfig[];

  /** 项目包含的源码仓库，用于把未复制的相对源码链接转换为 GitHub 链接。 */
  repositories: IProjectRepositoryConfig[];

  /**
   * 处理源文档中的旧路径、子模块目录或目录首页。
   * key 和 value 都是相对站点仓库根目录的源路径。
   */
  linkAliases?: Record<string, string>;
}

/**
 * 本组织的项目沿用 GitHub 仓库名作为 packages 子目录，源码链接统一指向主分支。
 * @param name 在 .gitmodules 中登记的仓库名。
 * @returns 供扫描器和源码链接转换共用的仓库信息。
 */
function repository(name: string): IProjectRepositoryConfig {
  return {
    root: `packages/${name}`,
    url: `https://github.com/micro-scaff/${name}`,
    branch: "main"
  };
}

/**
 * 为同名仓库生成项目入口，默认递归发布 docs。其他位置的说明文件需要显式列出，
 * 避免将源码、内部工作目录或整个仓库当成文档复制。
 * @param id 项目路由和主仓库名称。
 * @param text 侧边栏和文档中心显示的项目名。
 * @param sections 按阅读顺序排列的文档分组。
 * @returns 包含主仓库 README 和项目文档分区的配置。
 */
function project(id: string, text: string, sections: IProjectSectionConfig[]): IProjectConfig {
  const source = repository(id);

  return {
    id,
    text,
    entry: {
      text: "项目介绍",
      source: `${source.root}/README.md`,
      target: "index.md"
    },
    sections,
    repositories: [
      source
    ]
  };
}

/**
 * 指定一个独立页面。入口 README 和文档目录采用同一条 index.md 约定。
 * @param source 相对于 packages 的源文档路径。
 * @param target 相对于项目发布目录的目标文件。
 * @param text 页面在侧边栏中的简短名称。
 * @returns 可在分组中手动排列的页面配置。
 */
function page(source: string, target: string, text: string): IProjectEntryConfig {
  return {
    source: `packages/${source}`,
    target,
    text
  };
}

/**
 * 按原目录结构扫描同名仓库下的 docs，保留上游文档的层级和相对引用。
 * @param id 主仓库名称。
 * @param text 分区标题。
 * @returns 自动发现文档和附件的分区。
 */
function docs(id: string, text: string): IProjectSectionConfig {
  return {
    text,
    docsDir: `packages/${id}/docs`,
    targetDir: "docs",
    collapsed: true
  };
}

// 首个项目仍是“项目实践”的入口。保留已发布的 web 和 server 路径，兼容已有收藏及外部引用。
const flowTalk = project("flow-talk", "流言", [
  {
    ...docs("flow-talk", "项目文档"),
    entries: [
      page("flow-talk/CHANGELOG.md", "changelog.md", "更新日志"),
      page("flow-talk/CONTRIBUTING.md", "contributing.md", "贡献指南")
    ]
  },
  {
    text: "Web 客户端",
    entry: {
      ...page("flow-talk-web/README.md", "web/index.md", "Web 客户端介绍"),
      newTabLinks: [
        "../flow-talk-server/docs/OVERVIEW.md",
        "../flow-talk-server/docs/openapi.json"
      ]
    },
    docsDir: "packages/flow-talk-web/docs",
    targetDir: "web",
    menuText: "filename",
    collapsed: true
  },
  {
    text: "服务端",
    entry: page("flow-talk-server/README.md", "server/index.md", "服务端介绍"),
    docsDir: "packages/flow-talk-server/docs",
    targetDir: "server/docs",
    menuText: "filename",
    collapsed: true
  }
]);

const projects: IProjectConfig[] = [
  {
    ...flowTalk,
    repositories: [
      ...flowTalk.repositories,
      repository("flow-talk-web"),
      repository("flow-talk-server")
    ],
    linkAliases: {

      // 站点将子模块独立检出到 packages，主仓库中的相对路径需映射到同一份文件。
      "packages/flow-talk/flow-talk-web": "packages/flow-talk-web",
      "packages/flow-talk/flow-talk-server": "packages/flow-talk-server",
      "packages/flow-talk-server/docs": "packages/flow-talk-server/docs/OVERVIEW.md",
      "packages/flow-talk-server/docs/数据库": "packages/flow-talk-server/docs/数据库/数据库落地执行指南.md",
      "packages/flow-talk-server/docs/Alibaba Cloud Linux 3 部署指南.md": "packages/flow-talk-server/docs/部署指南.md"
    }
  },
  project("desk-hub", "DeskHub", [
    docs("desk-hub", "使用与开发"),
    {
      text: "测试与验收",
      entry: page("desk-hub/scripts/screenshot/README.md", "screenshot/index.md", "截屏、标注与贴图验证")
    }
  ]),
  project("desk-go", "DeskGo", [
    {
      text: "跨端开发",
      entry: page("desk-go/apps/harmony/README.md", "harmony/index.md", "鸿蒙工程"),
      docsDir: "packages/desk-go/docs/agents",
      targetDir: "docs/agents"
    }
  ]),
  project("product-gallery", "商品预览（Product Gallery）", [
    {
      text: "开发与部署",
      entries: [
        page("product-gallery/OVERVIEW.md", "overview.md", "项目说明"),
        page("product-gallery/IMPLEMENTATION.md", "implementation.md", "实施说明"),
        page("product-gallery/web/README.md", "web/index.md", "Web 客户端"),
        page("product-gallery/server/README.md", "server/index.md", "服务端"),
        page("product-gallery/deploy/README.md", "deploy/index.md", "生产打包与启动")
      ]
    },
    docs("product-gallery", "需求、方案与验收")
  ]),
  project("company-website-template", "企业官网模板", [
    {
      text: "应用与服务",
      entries: [
        page("company-website-template/web/README.md", "web/index.md", "官网"),
        page("company-website-template/admin/README.md", "admin/index.md", "管理后台"),
        page("company-website-template/server/README.md", "server/index.md", "服务端")
      ]
    },
    docs("company-website-template", "需求、方案与验收")
  ]),
  project("template-vue-mobile-tdesign", "Vue 移动端模板（TDesign）", [
    {
      ...docs("template-vue-mobile-tdesign", "开发指南"),
      entry: page("template-vue-mobile-tdesign/package-components/README.md", "package-components/index.md", "组件工程")
    }
  ])
];

export type {
  IProjectRepositoryConfig as ProjectRepositoryConfig,
  IProjectEntryConfig as ProjectEntryConfig,
  IProjectSectionConfig as ProjectSectionConfig,
  IProjectConfig as ProjectConfig
};
export default projects;
