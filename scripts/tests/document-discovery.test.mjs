/** 验证文档发现、项目扫描、搜索分词和侧栏入口在站点构建中的一致性。 */
import MiniSearch from "minisearch";

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  execFileSync
} from "node:child_process";
import {
  test
} from "node:test";

import {
  registerDocument,
  writeDocumentCatalog
} from "../utils/document-catalog.js";
import {
  resolveProjects
} from "../../.vitepress/project-documents.ts";
import menuProject from "../../.vitepress/menu/menu-project.ts";
import {
  tokenizeDocumentation
} from "../../.vitepress/search.ts";

test("文档目录保留源文件更新日期，不再生成面包屑概览页", () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "micro-scaff-discovery-"));

  try {
    const repo = path.join(fixture, "repo");

    const site = path.join(fixture, "site");

    fs.mkdirSync(repo);
    execFileSync("git", [
      "init",
      "-q",
      repo
    ]);

    /**
     * 在独立的测试仓库中固定提交日期，使目录时间不依赖当前机器时区和时钟。
     * @param {string[]} args 要执行的 Git 子命令及参数。
     * @returns {Buffer} Git 的标准输出。
     */
    const git = args => {
      return execFileSync("git", [
        "-C",
        repo,
        ...args
      ], {
        stdio: "pipe",
        env: {
          ...process.env,
          GIT_AUTHOR_DATE: "2025-01-02T12:00:00+08:00",
          GIT_COMMITTER_DATE: "2025-01-02T12:00:00+08:00"
        }
      });
    };

    for (const [
      file,
      content
    ] of [
        [
          "learn/工程化/Webpack.md",
          "# 一、构建流程\n正文"
        ],
        [
          "learn/工程化/README.md",
          "# 工程化概览"
        ],
        [
          "learn/未提交.md",
          "# 新文章"
        ],
        [
          "learn/myindex.md",
          "# 边界文件名"
        ],
        [
          "interview-files/hidden.md",
          "# 隐藏分类文章"
        ]
      ]) {
      const source = path.join(repo, file);

      const target = path.join(site, "src", file);

      fs.mkdirSync(path.dirname(source), {
        recursive: true
      });
      fs.mkdirSync(path.dirname(target), {
        recursive: true
      });
      fs.writeFileSync(source, content);
      fs.writeFileSync(target, content);
      registerDocument(source, target);
    }

    git([
      "add",
      "learn/工程化",
      "interview-files"
    ]);
    git([
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "commit",
      "-qm",
      "docs"
    ]);
    writeDocumentCatalog(site);
    const catalog = JSON.parse(fs.readFileSync(path.join(site, ".vitepress/generated/documents.json"), "utf8"));

    assert.equal(catalog.documents.find(doc => {
      return doc.relative.endsWith("Webpack.md");
    }).title, "Webpack");
    assert.equal(catalog.documents.find(doc => {
      return doc.relative.endsWith("Webpack.md");
    }).updated, "2025-01-02T12:00:00+08:00");
    assert.equal(catalog.documents.find(doc => {
      return doc.relative.endsWith("未提交.md");
    }).updated, null);
    assert.equal(catalog.documents.find(doc => {
      return doc.relative.endsWith("myindex.md");
    }).url, "/learn/myindex.html");
    assert.equal(fs.readFileSync(path.join(site, "src/learn/工程化/README.md"), "utf8"), "# 工程化概览");
    assert.ok(!fs.existsSync(path.join(site, "src/learn/工程化/index.md")));
    assert.ok(!fs.existsSync(path.join(site, "src/learn/index.md")));
    assert.ok(!("parents" in catalog));
    const home = JSON.parse(fs.readFileSync(path.join(site, ".vitepress/generated/homepage.json"), "utf8"));

    assert.ok(home.recent.every(doc => {
      return doc.updated;
    }));
    assert.ok(home.recent.length > 0);
    assert.ok(home.recent.every(doc => {
      return !doc.relative.startsWith("interview-files/");
    }));
    assert.ok(home.featured.every(doc => {
      return !doc.relative.startsWith("interview-files/");
    }));
    assert.ok(catalog.documents.some(doc => {
      return doc.relative === "interview-files/hidden.md";
    }), "保留原文章访问信息");
  } finally {
    fs.rmSync(fixture, {
      recursive: true,
      force: true
    });
  }
});

test("项目扫描保留附件原名，菜单处理标题和隐藏页时不会影响文件复制", () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "micro-scaff-project-"));

  try {
    const docs = path.join(fixture, "docs");

    const assets = path.join(docs, "assets");

    fs.mkdirSync(assets, {
      recursive: true
    });
    fs.writeFileSync(path.join(fixture, "README.md"), "# 示例项目");
    fs.writeFileSync(path.join(docs, "README.md"), "---\n# 注释\n---\n# C#");
    fs.writeFileSync(path.join(docs, "myindex.md"), "---\norder: 1\n---\n# 进阶示例 ###");
    fs.writeFileSync(path.join(docs, "hidden.md"), "---\nsidebar: false\n---\n# 隐藏");
    fs.writeFileSync(path.join(assets, "README.md"), "# 附件说明");
    fs.writeFileSync(path.join(assets, "index.md"), "# 附件目录");

    const [
      project
    ] = resolveProjects(fixture, [
      {
        id: "demo",
        text: "示例",
        entry: {
          source: "README.md",
          target: "index.md"
        },
        sections: [
          {
            text: "指南",
            docsDir: "docs",
            targetDir: "guide"
          }
        ],
        repositories: []
      }
    ]);

    const menu = project.groups[0].items.map(item => {
      return [
        item.text,
        item.target
      ];
    });

    assert.deepEqual(menu, [
      [
        "C#",
        "guide/index.md"
      ],
      [
        "进阶示例",
        "guide/myindex.md"
      ]
    ]);

    const files = new Map(project.files.map(file => {
      return [
        file.target,
        file.kind
      ];
    }));

    assert.equal(files.get("guide/hidden.md"), "document");
    assert.equal(files.get("guide/assets/README.md"), "asset");
    assert.equal(files.get("guide/assets/index.md"), "asset");
  } finally {
    fs.rmSync(fixture, {
      recursive: true,
      force: true
    });
  }
});

/**
 * 在站点之外生成自包含的项目文档样例，测试结束时只清理自己的临时目录。
 * @param {import("node:test").TestContext} context 当前测试的生命周期。
 * @param {Record<string, string>} files 相对路径及文件内容。
 * @returns {string} 临时站点根目录。
 */
function projectFixture(context, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "micro-scaff-project-"));

  context.after(() => {
    fs.rmSync(root, {
      recursive: true,
      force: true
    });
  });

  for (const [
    relative,
    content
  ] of Object.entries(files)) {
    const file = path.join(root, relative);

    fs.mkdirSync(path.dirname(file), {
      recursive: true
    });
    fs.writeFileSync(file, content);
  }

  return root;
}

test("项目菜单按入口顺序去重，单页项目直达，空分区和隐藏页保留复制结果", context => {
  const root = projectFixture(context, {
    "repo/README.md": "# 介绍",
    "repo/docs/guide.md": "# 使用",
    "repo/docs/install.md": "# 安装",
    "repo/docs/README.md": "# 指南",
    "repo/docs/index.md": "# 首页",
    "repo/docs/draft/内部.md": "# 草稿",
    "repo/files/hidden.md": "---\nsidebar: false\n---\n# 隐藏",
    "repo/files/api.json": "{}"
  });

  const single = {
    id: "demo",
    text: "示例",
    entry: {
      source: "repo\\README.md",
      target: "index.md"
    },
    sections: [
      {
        text: "资料",
        docsDir: "repo/files",
        targetDir: "files"
      }
    ],
    repositories: []
  };

  const guide = {
    source: "repo/docs/guide.md",
    target: "manual/guide.md"
  };

  const expanded = {
    ...single,
    id: "app",
    text: "应用",
    sections: [
      {
        text: "指南",
        entry: guide,
        entries: [
          guide,
          {
            source: "repo/docs/install.md",
            target: "manual\\install.md"
          }
        ],
        docsDir: "repo\\docs",
        targetDir: "web\\docs",
        ignore: [
          ".\\draft\\"
        ],
        menuText: "filename"
      }
    ]
  };

  const resolved = resolveProjects(root, [
    expanded,
    single
  ]);

  const {
    menu, nav
  } = menuProject(resolved);

  assert.equal(nav.link, "/projects/app/");
  assert.equal(menu[0].collapsed, true);
  assert.equal(menu[0].items[0].link, "/projects/app/");
  assert.deepEqual(menu[0].items[1].items.map(item => {
    return item.link;
  }), [
    "/projects/app/manual/guide",
    "/projects/app/manual/install",
    "/projects/app/web/docs/",
    "/projects/app/web/docs/README"
  ]);
  assert.deepEqual(menu[1], {
    text: "示例",
    link: "/projects/demo/"
  });
  assert.equal(resolved[0].files.length, 5);
  assert.equal(resolved[1].files.length, 3);
  assert.equal(menuProject([]), undefined);
});

test("过深的项目目录仍能访问，标题按纯文本显示，同名页面保持独立链接", context => {
  const root = projectFixture(context, {
    "README.md": "# 演示",
    "docs/a/b/c/d/e/demo.ts.md": "# <Button>",
    "docs/a/b/c/d/e/other.md": "# <Button>"
  });

  const resolved = resolveProjects(root, [
    {
      id: "demo",
      text: "示例",
      entry: {
        source: "README.md",
        target: "index.md"
      },
      sections: [
        {
          text: "文档",
          docsDir: "docs",
          targetDir: "docs"
        }
      ],
      repositories: []
    }
  ]);

  const {
    menu
  } = menuProject(resolved);

  const links = menu[0].items[1].items[0].items[0].items[0].items;

  assert.deepEqual(links.map(item => {
    return item.text;
  }), [
    "d / e / &lt;Button&gt;",
    "d / e / &lt;Button&gt;（2）"
  ]);
  const paths = new Set(links.map(item => {
    return item.link;
  }));

  assert.ok(paths.has("/projects/demo/docs/a/b/c/d/e/demo.ts.html"));
  assert.ok(paths.has("/projects/demo/docs/a/b/c/d/e/other"));
});

test("项目扫描在复制之前拦截越界配置和归一化后重复的发布路径", context => {
  const root = projectFixture(context, {
    "README.md": "# 示例",
    "docs/use.md": "# 使用",
    "docs/use.html": "已发布的静态附件"
  });

  const project = {
    id: "demo",
    text: "示例",
    entry: {
      source: "README.md",
      target: "index.md"
    },
    sections: [],
    repositories: []
  };

  /**
   * 仅替换待验证的分区，复用同一份有效的项目入口。
   * @param {object} section 本轮待校验的分区配置。
   * @returns {object[]} 扫描结果，遇到配置冲突时抛出错误。
   */
  const scan = section => {
    return resolveProjects(root, [
      {
        ...project,
        sections: [
          section
        ]
      }
    ]);
  };

  const guide = {
    text: "文档",
    docsDir: "docs",
    targetDir: "docs"
  };

  for (const docsDir of [
    "../docs",
    "..\\docs",
    "C:\\docs",
    "/docs"
  ]) {
    assert.throws(() => {
      return scan({
        ...guide,
        docsDir
      });
    }, /越界/);
  }

  assert.throws(() => {
    return scan(guide);
  }, /输出路径重复/);

  const other = {
    source: "docs/use.md",
    target: "docs/../Index.md"
  };

  const section = {
    text: "指南",
    entries: [
      other
    ]
  };

  assert.throws(() => {
    return scan(section);
  }, /输出路径重复/);
  assert.throws(() => {
    return resolveProjects(root, [
      {
        ...project,
        entry: {
          ...other,
          target: "../index.md"
        }
      }
    ]);
  }, /越界/);
  assert.throws(() => {
    return resolveProjects(root, [
      project,
      project
    ]);
  }, /ID 重复/);
});

test("中文及英文关键词能命中文档标题和正文", () => {
  const index = new MiniSearch({
    fields: [
      "title",
      "text"
    ],
    tokenize: tokenizeDocumentation
  });

  index.addAll([
    {
      id: "webpack",
      title: "Webpack 构建流程",
      text: "Loader 负责转换模块内容。"
    },
    {
      id: "performance",
      title: "性能优化",
      text: "首屏加载可以通过缓存和图片压缩改善。"
    }
  ]);

  for (const [
    query,
    id
  ] of [
      [
        "Webpack",
        "webpack"
      ],
      [
        "构建",
        "webpack"
      ],
      [
        "转换",
        "webpack"
      ],
      [
        "图片",
        "performance"
      ],
      [
        "首屏",
        "performance"
      ]
    ]) {
    assert.equal(index.search(query)[0]?.id, id, query);
  }
});

test("每个被搜索收录的文档分区都有非空侧边栏", async () => {
  const {
    default: createConfig
  } = await import("../../.vitepress/config.mts");

  const {
    themeConfig
  } = await createConfig();

  const catalog = JSON.parse(fs.readFileSync(".vitepress/generated/documents.json", "utf8"));

  const {
    sidebar
  } = themeConfig;

  for (const doc of catalog.documents) {
    const prefix = Object.keys(sidebar).find(prefix => {
      return (`/${doc.relative}`).startsWith(prefix);
    });

    assert.ok(prefix, `缺少侧边栏分区：${doc.relative}`);
    assert.ok(sidebar[prefix].length, `侧边栏为空：${doc.relative}`);
  }

  assert.ok(sidebar["/interview-files/"]?.length, "面试资料搜索结果必须保留左侧目录");
});
