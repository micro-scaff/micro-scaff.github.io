/** 验证项目文档复制时的 Markdown 地址映射，使用内存清单，不读写真实发布目录。 */
import assert from "node:assert/strict";
import path from "node:path";
import {
  test
} from "node:test";

import {
  parseProjectPage,
  rewriteMarkdown
} from "../copy-project-docs.js";

const project = {
  id: "demo",
  repositories: [
    {
      root: "packages/demo",
      url: "https://github.com/example/demo",
      branch: "main"
    },
    {
      root: "scripts",
      url: "https://github.com/example/server",
      branch: "main"
    }
  ],
  linkAliases: {

    // 复用项目内实际存在的目录模拟独立检出的子仓库，无需为测试拉取额外仓库。
    "packages/demo/server": "scripts",
    "scripts/旧 说明.md": "scripts/guide.md",
    "scripts/docs": "scripts/guide.md"
  }
};

const document = {
  source: "packages/demo/README.md",
  target: "index.md",
  newTabLinks: [
    "server/guide.md",
    "server/myindex.md",
    "server/openapi.json"
  ]
};

const map = new Map([
  [
    "packages/demo/docs/README.md",
    "docs/index.md"
  ],
  [
    "packages/demo/docs/版本 1(中文).md",
    "docs/版本 1(中文).md"
  ],
  [
    "packages/demo/docs/C#.md",
    "docs/C#.md"
  ],
  [
    "packages/demo/docs/50%.md",
    "docs/50%.md"
  ],
  [
    "packages/demo/images/logo.png",
    "media/logo.png"
  ],
  [
    "scripts/guide.md",
    "server/index.md"
  ],
  [
    "scripts/myindex.md",
    "server/myindex.md"
  ],
  [
    "scripts/openapi.json",
    "server/api/openapi.json"
  ]
].map(([
  source,
  target
]) => {
  return [
    path.resolve(source),
    path.resolve("src/projects/demo", target)
  ];
}));

/**
 * 按同一项目的发布清单重写内存文档。
 * @param {string} content 输入 Markdown 原文。
 * @param {object} overrides 需要覆盖的当前页面配置。
 * @returns {string} 可交给 VitePress 的 Markdown。
 */
function render(content, overrides = {}) {
  return rewriteMarkdown(parseProjectPage(content), {
    ...document,
    ...overrides
  }, project, map);
}

test("支持流言的同级子仓库、文档旧址和未纳入站点的源码链接", () => {
  assert.equal(render("[旧版](<server/旧 说明.md#章节>)"), "[旧版](./server/index.md#章节)");
  assert.equal(render("[旧版](server/旧 说明.md)"), "[旧版](./server/index.md)");
  assert.equal(render("[示例](未发布 说明.md)"), "[示例](未发布 说明.md)");
  assert.equal(render("[目录](server/docs/)"), "[目录](./server/index.md)");
  assert.equal(render("[服务](server/service.go#L1-L8)"), "[服务](https://github.com/example/server/blob/main/service.go#L1-L8)");
  assert.equal(render("[测试](server/tests/)"), "[测试](https://github.com/example/server/tree/main/tests)");
  assert.equal(render("[服务](server-other/a.ts)"), "[服务](https://github.com/example/demo/blob/main/server-other/a.ts)");
  assert.equal(render("[上级目录](../../outside/a.ts)"), "[上级目录](../../outside/a.ts)");
});

test("带空格的尖括号路径、已编码路径、括号、百分号和井号只编码一次", () => {
  const filename = encodeURIComponent("版本 1").concat("%28", encodeURIComponent("中文"), "%29.md");

  const expected = `[详情](./docs/${filename}?a=1#小节)`;

  assert.equal(render("[详情](<docs/版本 1(中文).md?a=1#小节>)"), expected);
  assert.equal(render("[详情](docs/版本%201(中文).md?a=1#小节)"), expected);
  assert.equal(render("[语言](docs/C%23.md)"), "[语言](./docs/C%23.md)");
  assert.equal(render("[比例](docs/50%.md)"), "[比例](./docs/50%25.md)");
  assert.equal(render("[介绍](docs/)"), "[介绍](./docs/index.md)");
});

test("新页面只转换 Markdown 文件名，保留查询、锚点、附件地址和安全属性", () => {
  const attributes = "target=\"_blank\" rel=\"noopener noreferrer\"";

  assert.equal(render("[服务](server/guide.md?ref=index.md&sort=1#片段)"), `<a href="./server/?ref=index.md&amp;sort=1#片段" ${attributes}>服务</a>`);
  assert.equal(render("[文档](server/myindex.md)"), `<a href="./server/myindex.html" ${attributes}>文档</a>`);
  assert.equal(render("[接口](server/openapi.json?ref=file.md)"), `<a href="./server/api/openapi.json?ref=file.md" ${attributes}>接口</a>`);
});

test("已发布图片按页面深度重定位，仓库中的其他图片使用可嵌入的原文件地址", () => {
  assert.equal(render("[![徽标](images/logo.png)](docs/)"), "[![徽标](./media/logo.png)](./docs/index.md)");
  assert.equal(render("[![徽标](images/logo.png)](https://example.org)"), "[![徽标](./media/logo.png)](https://example.org)");
  const doc = {
    source: "packages/demo/docs/README.md",
    target: "pages/docs/index.md"
  };

  assert.equal(render("![徽标](../images/logo.png \"应用图标\")", doc), "![徽标](../../media/logo.png \"应用图标\")");
  assert.equal(render("![系统](../server/screen.png)", doc), "![系统](https://raw.githubusercontent.com/example/server/main/screen.png)");
});

test("正文、表格和引用参与地址映射，代码中的标题与链接示例保持原样", () => {
  const link = "[图片](images/logo.png)";

  const lines = [
    "---",
    "title: 说明",
    "---",
    "```markdown",
    "# 演示",
    link,
    "```",
    "# 原文",
    "",
    `\`${link}\` ${link}`,
    "",
    `> ${ link}`,
    "",
    "| 列 |",
    "| --- |",
    `| ${link} |`,
    "",
    `\\${link} ${link}`,
    ""
  ];

  const body = render(lines.join("\r\n"), {
    heading: "项目入口"
  });

  assert.ok(body.includes(`# 演示\r\n${link}\r\n\`\`\``));
  assert.ok(body.includes("# 项目入口\r\n"));
  assert.ok(body.includes(`\`${link}\` [图片](./media/logo.png)`));
  assert.ok(body.includes("> [图片](./media/logo.png)"));
  assert.ok(body.includes("| [图片](./media/logo.png) |"));
  assert.ok(body.includes(`\\${link} [图片](./media/logo.png)`));
  const sample = `- 示例\n  ~~~md\n  ${link}\n  ~~~\n  `;

  assert.equal(render(sample + link), `${sample}[图片](./media/logo.png)`);
});

test("站点绝对路径、外部协议和当前文档的查询与锚点保持原样", () => {
  const content = "[首页](/) [文档](//example.org/page) [外链](https://example.org/) [联系](mailto:test@example.org) [锚点](#开始) [查询](?v=1)";

  assert.equal(render(content), content);
});

test("项目章节保留标题中的版本号和顿号，查询、代码示例与歧义标题不受影响", () => {
  const page = parseProjectPage("### 1.11.0 实施验收\n\n## 头像、消息与搜索\n\n## 1.2 记录\n\n## 12 记录");

  const pages = new Map([
    [
      path.resolve("src/projects/demo/docs/index.md"),
      page
    ]
  ]);

  const current = parseProjectPage("[验收](docs/?v=1#1110-实施验收) [回归](docs/#头像消息与搜索) [重复](docs/#12-记录)");

  const output = rewriteMarkdown(current, document, project, map, {
    pages
  });

  assert.equal(decodeURIComponent(output), "[验收](./docs/index.md?v=1#1.11.0-实施验收) [回归](./docs/index.md#头像、消息与搜索) [重复](./docs/index.md#12-记录)");
  const samePage = "### 1.11.0 实施验收\n\n[跳转](#1110-实施验收)\n\n`[示例](#1110-实施验收)`";

  assert.equal(decodeURIComponent(render(samePage)), samePage.replace("[跳转](#1110-", "[跳转](#1.11.0-"));
});
