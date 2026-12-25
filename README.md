# micro-scaff.github.io

文档

## 知识库与独立工具页

- 首页提供分类、精选、最近更新、本机阅读记录及收藏。
- `/document-center/`：全部文档、分类筛选、最近阅读、收藏。
- `/developer-tools/`：JSON 格式化、代码对比、日期时间、颜色、编码与 URL、正则、Markdown、常用工具集（IP / DNS 查询、文本处理）、HTTP 接口请求和图片物体计数。除主动发起的网络查询和接口调用外，输入内容均在浏览器本地处理。
- 工具箱链接加上 `view=standalone` 可只显示当前工具，例如 `/developer-tools/?tool=object-count&view=standalone`。省略该参数或使用 `view=toolbox` 时显示完整工具箱。
- 打开 `/developer-tools/?tool=object-count`，选择或拖入一张不超过 20 MB 的 JPG、PNG 或 WebP 图片，触屏设备也可以拍照。HEIC 和 HEIF 照片需浏览器能直接解码。结果显示总数和各组数量，用颜色和组号标记物体。点击某组可单独查看，再次点击恢复全部。图片只在浏览器内处理，识别成功后自动保存本地历史，不会上传。
- 阅读记录、收藏和阅读设置保存在当前浏览器，不需要账号或服务端。

独立功能页源码位于 `pages/`，组件和主题位于 `.vitepress/theme/`。构建时自动复制页面，不必修改 `packages/` 内的原始文档。

### 工具箱目录

`.vitepress/theme/DeveloperToolbox.vue` 负责卡片导航、地址同步和工作区切换。每个主工具在 `.vitepress/theme/toolbox/<工具标识>/index.vue` 提供入口，目录名与地址中的 `tool` 参数一致。子工具归入各自主工具，例如 URL 参数编辑在 `encoding/components/`，IP、DNS 和文本处理在 `common/components/`。

- 工具内部按需设置 `components/`、`utils/` 和 `workers/`，分别存放专用组件、处理函数和后台线程。
- 多个工具共用的组件和函数放在 `toolbox/components/` 与 `toolbox/utils/`。全屏与操作提示放在 `toolbox/composables/`，公共样式放在 `toolbox/styles/`。
- 新增主工具时，在 `toolbox/config/tools.ts` 登记卡片并在 `DeveloperToolbox.vue` 挂载工作区。路由从卡片配置读取有效的主工具标识。

### 图片物体计数

历史记录按最近识别时间倒序显示本地年月日时分秒、个数和缩略图，每次读取 20 条。点击记录可直接查看当时的图片和标记。「重新识别」会更新同一条记录。识别到 0 个也会保存，识别失败不会写入。

历史记录通过 IndexedDB 保存在当前浏览器中，包含最长边 1600 像素以内的预览图、缩略图和计数结果。普通模式与独立模式在同一站点下共享记录。不同设备、浏览器或端口的记录相互独立。「清空」只移除当前预览。删除单条记录或「清空历史」时会弹窗确认。清除站点数据也会删除本地历史。

保存时如果浏览器提示存储空间不足，工具会按最近识别时间从早到晚逐条移除旧记录，每移除一条就重试，直到保存成功或没有可替换的记录。较大的图片可能覆盖多条记录。正在重新识别的记录会保留。自动移除的记录无法恢复。

选图后默认自动计数。工具会按形状、大小和颜色分组。对于成束的透明笔帽，工具会查找相邻的多层圆环，合并同一端面的内外圈。分开放置的零件适合使用纯色背景，成束的笔和管材建议正对端面拍摄。粘连、反光、明显阴影或遮挡可能影响数量。轮廓或端面候选超过 500 个时，需要裁剪图片分批计数。

背景复杂或轮廓不可靠时，工具会自动使用 [EfficientDet-Lite2](https://ai.google.dev/edge/mediapipe/solutions/vision/object_detector)。该模型支持 COCO 的 80 个常见类别，对专用工业零件可能漏计。页面只显示颜色和组号，无需选择模型或物品类别。

#### 微信及手机浏览器

手机上可直接打开[图片物体计数独立页](https://micro-scaff.github.io/developer-tools/?tool=object-count&view=standalone)。可从相册选图，支持相机的设备也可以拍照。若手机浏览器无法解码 HEIC 或 HEIF，请转为 JPG 或使用截图。识别过程可随时取消，取消或失败不会写入零个结果。重新识别中断后保留上次成功的结果。

- **轮廓与端面**使用随页面加载的本地算法，输入长边最多 900 像素。无需另外下载模型，也不依赖 WebGL、WebAssembly、OffscreenCanvas 或 ImageBitmap。工作线程启动失败、无响应或传输异常时，页面自动改为分步计算。
- **通用识别**需要 WebAssembly SIMD 和 WebGL 2。线程无法使用离屏画布时，会尝试在独立的同源文档中使用普通画布。首次从本站加载模型和运行库约 22 MB，网络较慢时可查看读取进度。连续 18 秒没有进展或加载超过 75 秒会停止，保留当前预览。可改善网络后点击「重新识别」。若微信内置浏览器不具备所需能力，可通过右上角菜单在系统浏览器中打开后重新选图。
- **历史记录**依赖当前浏览器允许使用 IndexedDB。存储被禁用、空间不足或保存超时不影响当前结果。微信和系统浏览器可能使用不同的存储空间。

识别路径按实际能力选择，适用于在 iOS、安卓和鸿蒙上分别检查微信及系统浏览器。回归时建议在两种入口各检查相册选图、拍照、成束端面、复杂背景、弱网取消后重试、连续换图和重新打开历史。桌面端缩小视口只能验证布局，不能代表各系统相机和内置浏览器的实际表现。

[MediaPipe 原始模型](https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/int8/1/efficientdet_lite2.tflite)保存在 `public/models/efficientdet_lite2_int8.tflite`，构建时在 `models/` 下附带 Apache 2.0 许可证和第三方声明。

站点统一使用根目录的 [tsconfig.json](./tsconfig.json)。首次准备好外部仓库后，先运行 `npm run copy:md` 生成文档目录，再运行 `npm run typecheck` 检查 VitePress 配置、主题、Vue 模板、工具箱和 Worker。运行 `npm run docs:check` 可完成生产构建、类型检查与自动化回归测试。

## 代码规范

执行 `npm install` 后，在仓库根目录运行 `npm run lint`，即可依次执行 Prettier、ESLint 和 Stylelint 检查。默认只报告问题，任一检查失败都会返回非零退出码。

运行 `npm run lint -- --fix` 会将可自动修复的改动写入文件。两种模式都会跳过子仓库、生成目录、静态资源和项目技能目录。

## 更新 packages

> **注意**
>
> `npm run boot` 会先执行 `rm -fr packages`，删除整个 `packages/` 目录，包括子仓库中未提交的更改、未跟踪文件和只保存在本机的提交。随后执行 `npm i`，再按 `.gitmodules` 重新克隆外部仓库。首次初始化或需要完全重建时使用，执行前请将需要保留的内容备份到该目录之外。

日常同步使用 `npm run update:packages`。该命令只克隆缺少的仓库，已有仓库使用快进更新。只需重新生成站点内容时，运行 `npm run copy:md` 即可。

更新脚本会把外部仓库的推送地址设为 `no_push_allowed`，防止本地误推。脚本完成后会自动提交并推送主仓库的 `packages` 指针和 `.gitmodules` 变化。在 CI 或暂存区已有改动时跳过自动提交和推送。

## 登记外部仓库

在 [`.gitmodules`](./.gitmodules) 中为公开仓库增加一项，并在项目配置中使用相同的源目录。例如：

```ini
[submodule "packages/example"]
    path = packages/example
    url = https://github.com/micro-scaff/example.git
```

本地检查新配置时，可执行 `CI=true npm run update:packages`，仅同步外部仓库，保留提交和推送操作供手动执行。

## 新增项目文档

项目展示由 [`.vitepress/projects.ts`](./.vitepress/projects.ts) 统一配置。构建时会读取真实文件目录，递归生成侧边栏，并把 Markdown、JSON、图片等资源复制到 `src/projects/<项目 ID>`。

> `src` 和 `public/projects` 是执行脚本时自动生成的目录，请不要直接修改。源文档及附件应放在 `packages` 下对应的项目仓库中。

项目实践沿用 [流言首页](https://micro-scaff.github.io/projects/flow-talk/) 作为导航入口。侧栏按项目分组，打开文档时展开所属项目。文档中心可以输入项目名和关键词组合筛选，例如 `流言 部署`。

| 项目入口                                                                              | 收录内容                                                               |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [流言](https://micro-scaff.github.io/projects/flow-talk/)                             | 主仓库的产品规格、架构、接口与验收文档，以及 Web、服务端文档和 OpenAPI |
| [DeskHub](https://micro-scaff.github.io/projects/desk-hub/)                           | 桌面工具使用指南、构建发布和截屏验证                                   |
| [DeskGo](https://micro-scaff.github.io/projects/desk-go/)                             | 跨端开发规范和鸿蒙工程                                                 |
| [商品预览](https://micro-scaff.github.io/projects/product-gallery/)                   | 商品展厅、Web、服务端、生产打包与验收                                  |
| [企业官网模板](https://micro-scaff.github.io/projects/company-website-template/)      | 官网、管理后台、服务端和实施方案                                       |
| [Vue 移动端模板](https://micro-scaff.github.io/projects/template-vue-mobile-tdesign/) | TDesign 工程、组件和移动端适配方案                                     |

### 1. 准备项目文档

推荐每个项目至少提供一个主入口 README，并把详细文档放在 `docs` 目录中。例如：

```text
packages/
├── example-web/
│   ├── README.md
│   └── docs/
│       └── 前端部署.md
└── example-server/
    ├── README.md
    └── docs/
        ├── OVERVIEW.md
        ├── openapi.json
        └── 数据库/
            ├── 数据库表创建.md
            └── 数据库表关系.md
```

`docs` 内的目录可以任意嵌套，不需要逐个登记文件。Markdown 会进入侧边栏；JSON、PDF、图片等普通文件不会生成菜单项，但会自动同步到 `public/projects`，并在正式构建中按原文件名和目录结构发布。

### 2. 注册项目

在 `.vitepress/projects.ts` 的 `projects` 数组中增加一个对象：

```ts
{
  // 用于页面路由，只能包含小写字母、数字和连字符。
  // 最终入口地址为 /projects/example/
  id: "example",
  text: "示例项目",

  // 项目的主页面。一个项目包含多个仓库时，可选择其中一个 README 作为入口。
  entry: {
    text: "项目介绍",
    heading: "示例项目",
    source: "packages/example-web/README.md",
    target: "index.md",

    // 可选：这些源 Markdown 链接在生成页面后使用新标签页打开。
    // 路径必须与 README.md 中写的相对地址完全一致。
    newTabLinks: [
      "../example-server/docs/OVERVIEW.md",
      "../example-server/docs/openapi.json"
    ]
  },

  // 一个项目可以聚合多个仓库或模块。
  sections: [
    {
      text: "Web 客户端",
      docsDir: "packages/example-web/docs",
      targetDir: "web",
      menuText: "filename"
    },
    {
      text: "服务端",
      entry: {
        text: "服务端介绍",
        source: "packages/example-server/README.md",
        target: "server/index.md"
      },
      docsDir: "packages/example-server/docs",
      targetDir: "server/docs",
      menuText: "filename"
    }
  ],

  // 用于把未复制到站点的源码相对链接转换为 GitHub 链接。
  repositories: [
    {
      root: "packages/example-web",
      url: "https://github.com/your-org/example-web",
      branch: "main"
    },
    {
      root: "packages/example-server",
      url: "https://github.com/your-org/example-server",
      branch: "main"
    }
  ],

  // 可选：兼容旧文件名，或给“目录链接”指定实际打开的页面。
  // key 和 value 都是相对当前站点仓库根目录的源文件路径。
  linkAliases: {
    "packages/example-server/docs":
      "packages/example-server/docs/OVERVIEW.md",
    "packages/example-server/docs/旧部署文档.md":
      "packages/example-server/docs/部署文档.md"
  }
}
```

配置字段说明：

| 字段                   | 说明                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `entry`                | 项目或分组的入口 Markdown。`heading` 只修改生成页面的第一个一级标题，不会修改源文件。                                    |
| `entries`              | 与分组 `entry` 配合使用，依次展示单个入口、手动登记的多个页面，再展示自动扫描结果。                                      |
| `sections`             | 项目下的文档分组，可配置多个仓库或模块。                                                                                 |
| `docsDir`              | 要递归扫描的源文档目录。                                                                                                 |
| `targetDir`            | 文档在 `src/projects/<id>` 下的输出目录，不同分组不能重复。                                                              |
| `menuText`             | `filename` 使用完整文件名；`heading` 优先使用 frontmatter `title` 或第一个一级标题。`OVERVIEW.md` 始终优先使用正文标题。 |
| `collapsed`            | 是否默认折叠当前一级分组。扫描出的子目录默认展开。                                                                       |
| `stripDirectoryPrefix` | 默认 `false`，保留完整文件名。设为 `true` 后，可将“数据库/数据库表关系”显示为“表关系”。                                  |
| `ignore`               | 不复制、不展示的相对路径列表；忽略目录时会同时忽略其内部文件。                                                           |
| `newTabLinks`          | 指定当前入口 Markdown 中需要新标签页打开的链接，并自动补充安全的 `rel` 属性。                                            |
| `repositories`         | 为未复制的源码文件生成 GitHub 地址。                                                                                     |
| `linkAliases`          | 处理旧路径、子模块目录前缀和没有默认页面的目录链接。                                                                     |

### 3. 控制文档菜单

自动扫描的 Markdown 可以在文件顶部添加 frontmatter：

```md
---
title: 菜单显示名称
order: 10
sidebar: true
---

# 页面标题
```

- `title`：在 `menuText: "heading"` 时覆盖侧边栏名称。
- `order`：数值越小，同级菜单越靠前。
- `sidebar: false`：复制并保留页面链接，但不显示在侧边栏。
- 未设置 `order` 时，`README.md`、`index.md` 和 `OVERVIEW.md` 会优先排列，其余内容按名称排序。
- 文件名和目录名可以添加 `01-`、`02-` 等数字前缀控制顺序，菜单会自动隐藏该前缀。
- 长文件名会自动换行并完整显示，不会用省略号截断。

### 4. Mermaid 图表

项目 Markdown 可以直接使用标准的 Mermaid 代码块，不需要导入组件：

````md
```mermaid
flowchart LR
  A[编写 Markdown] --> B[VitePress 构建]
  B --> C[渲染 SVG 图表]
```
````

站点会在浏览器端按需加载 Mermaid，并在切换明暗主题时重新渲染。语法错误会直接显示在图表位置，方便定位具体文档。

### 5. 本地检查

新增或调整文档后执行：

```bash
# 复制文档并启动开发服务器
npm run docs:dev

# 规范检查、正式构建、全站类型检查与回归测试
npm run lint
npm run docs:check
```

只需要重新生成 `src` 时，可以运行：

```bash
npm run copy:md
```

新增、删除或移动 `docsDir` 下的文件后需要重新执行以上命令，侧边栏会根据当前目录结构自动更新。
