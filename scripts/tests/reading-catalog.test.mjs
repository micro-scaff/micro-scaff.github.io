/** 检查正文阅读时长、文档 URL 归一化及跨文章关联规则。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  test
} from "node:test";

import {
  estimateReadingMinutes,
  registerDocument,
  writeDocumentCatalog
} from "../utils/document-catalog.js";
import {
  normalizeDocumentUrl
} from "../../.vitepress/document-paths.ts";
import projects from "../../.vitepress/projects.ts";
import {
  createDocumentMatcher
} from "../../.vitepress/theme/document-search.ts";

test("阅读时长按中英文正文估计，排除 frontmatter、代码围栏和隐藏内容", () => {
  const prose = `${"文".repeat(351)}\n${"word ".repeat(220)}`;

  assert.equal(estimateReadingMinutes(prose), 3);
  const ignored = "word ".repeat(1000);

  assert.equal(estimateReadingMinutes(`---\r\ntitle: ${ignored}\r\n---\r\n${prose}\n\`\`\`javascript\n${ignored}\n\`\`\`\n> ~~~\n> ${ignored}\n> ~~~\n<!-- ${ignored} -->\n<pre>${ignored}</pre>`), 3);
  assert.equal(estimateReadingMinutes(""), 1);
  assert.equal(estimateReadingMinutes(`~~~js\n${ignored}`), 1);
});

test("文档 URL 比较支持编码、站点 base、html/md、目录 index 和查询定位参数", () => {
  const expected = "/learn/Vue%203";

  for (const value of [
    "/learn/Vue 3",
    "/learn/Vue%203.html?resume=1#setup",
    "/learn/Vue 3.md",
    "https://micro-scaff.github.io/learn/Vue%203.html"
  ]) {
    assert.equal(normalizeDocumentUrl(value), expected);
  }

  assert.equal(normalizeDocumentUrl("/docs/learn/Vue%203.html", "/docs/"), expected);
  assert.equal(normalizeDocumentUrl("/projects/flow-talk/index.md"), "/projects/flow-talk");
  assert.equal(normalizeDocumentUrl("/projects/flow-talk/"), "/projects/flow-talk");
  assert.equal(normalizeDocumentUrl("/learn/myindex.html"), "/learn/myindex");
  assert.equal(normalizeDocumentUrl("/docs-old/file.md", "/docs/"), "/docs-old/file");
  assert.equal(normalizeDocumentUrl("/learn/50%.md"), "/learn/50%25");
  assert.equal(normalizeDocumentUrl("/learn/a%2Fb.md"), "/learn/a%2Fb");
  assert.equal(normalizeDocumentUrl("/learn/函数(一).html"), "/learn/%E5%87%BD%E6%95%B0%28%E4%B8%80%29");
});

test("项目名、仓库路径和标题可以组合检索，同名文章不混淆且旧目录仍可筛选", () => {
  const flow = {
    title: "部署指南",
    relative: "projects/flow-talk/server/docs/部署.md",
    projectName: "流言"
  };

  const desk = {
    title: "部署指南",
    relative: "projects/desk-hub/docs/部署.md",
    projectName: "桌面工具"
  };

  const note = {
    title: "部署指南",
    relative: "learn/工程化/基础流程.md"
  };

  const docs = [
    flow,
    desk,
    note
  ];

  assert.deepEqual(docs.filter(createDocumentMatcher("流言 部署")), [
    flow
  ]);
  assert.deepEqual(docs.filter(createDocumentMatcher("ｆｌｏｗ－ＴＡＬＫ server 部署")), [
    flow
  ]);
  assert.deepEqual(docs.filter(createDocumentMatcher("桌面工具    desk-hub")), [
    desk
  ]);
  assert.deepEqual(docs.filter(createDocumentMatcher("基础流程")), [
    note
  ]);
  assert.deepEqual(docs.filter(createDocumentMatcher("工程化")), []);
  assert.deepEqual(docs.filter(createDocumentMatcher("  ")), docs);
  assert.deepEqual(docs.filter(createDocumentMatcher("部署指南")), docs);
});

test("文档目录只关联站内真实文档，并保留预计阅读时间和项目名称", () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "micro-scaff-catalog-"));

  try {
    const files = [
      [
        "learn/start.md",
        "# 介绍\n[正文](./topic.md#part)\n[项目](../projects/demo/)\n[外部](https://example.com/learn/topic.md)\n[附件](./file.txt)\n[当前](#section)\n![图片](./ignored.md)\n```\n[示例代码](./ignored.md)\n```"
      ],
      [
        "learn/topic.md",
        "# Topic"
      ],
      [
        "learn/ignored.md",
        "# Ignored"
      ],
      [
        "projects/demo/index.md",
        "# Demo"
      ],
      [
        "projects/flow-talk/index.md",
        [
          "# 项目入口",
          "[部署](./部署(一).md#环境)",
          "[重复](./%E9%83%A8%E7%BD%B2%28%E4%B8%80%29.html)",
          "[指南](<./使用 指南.md>)",
          "<a href=\"./服务端.html\" target=\"_blank\" rel=\"noopener noreferrer\">服务端</a>",
          "`[代码示例](../../learn/ignored.md)`"
        ].join("\n\n")
      ],
      [
        "projects/flow-talk/部署(一).md",
        "# 部署指南"
      ],
      [
        "projects/flow-talk/使用 指南.md",
        "# 使用指南"
      ],
      [
        "projects/flow-talk/服务端.md",
        "# 服务端"
      ]
    ];

    for (const [
      filename,
      content
    ] of files) {
      const target = path.join(fixture, "src", filename);

      fs.mkdirSync(path.dirname(target), {
        recursive: true
      });
      fs.writeFileSync(target, content);
      registerDocument(target, target);
    }

    writeDocumentCatalog(fixture);
    const catalog = JSON.parse(fs.readFileSync(path.join(fixture, ".vitepress/generated/documents.json"), "utf8"));

    const start = catalog.documents.find(doc => {
      return doc.relative === "learn/start.md";
    });

    assert.deepEqual(start.relatedUrls, [
      "/learn/topic.html",
      "/projects/demo/"
    ]);
    assert.equal(start.readingMinutes, 1);
    assert.equal(start.projectName, undefined);

    const project = projects.find(item => {
      return item.id === "flow-talk";
    });

    const entry = catalog.documents.find(doc => {
      return doc.url === "/projects/flow-talk/";
    });

    assert.equal(entry.section, "项目实践");
    assert.equal(entry.projectName, project.text);
    assert.deepEqual(entry.relatedUrls.map(url => {
      return decodeURIComponent(url);
    }), [
      "/projects/flow-talk/部署(一).html",
      "/projects/flow-talk/使用 指南.html",
      "/projects/flow-talk/服务端.html"
    ]);
    assert.ok(catalog.documents.every(doc => {
      return Number.isSafeInteger(doc.readingMinutes) && doc.readingMinutes > 0;
    }));
  } finally {
    fs.rmSync(fixture, {
      recursive: true,
      force: true
    });
  }
});
