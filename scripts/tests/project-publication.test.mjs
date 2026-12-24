/**
 * 从生产构建产物检查真实项目入口、菜单、正文链接和章节定位。
 * 仅检查本站发布的文件，外部资源不发起网络请求。
 */
import assert from "node:assert/strict";
import {
  execFileSync
} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  test
} from "node:test";

import projects from "../../.vitepress/projects.ts";
import {
  resolveProjects
} from "../../.vitepress/project-documents.ts";

const root = path.resolve(".vitepress/dist");

const site = "https://micro-scaff.github.io";

const {
  documents
} = JSON.parse(fs.readFileSync(".vitepress/generated/documents.json", "utf8"));

test("项目仓库均可从发布清单获取，文档与附件都进入对应的发布目录", () => {
  const catalog = new Map(documents.map(doc => {
    return [
      doc.relative,
      doc
    ];
  }));

  const resolved = resolveProjects(process.cwd(), projects);

  for (const project of resolved) {
    for (const repository of project.repositories) {
      const remote = execFileSync("git", [
        "config",
        "-f",
        ".gitmodules",
        "--get",
        `submodule.${repository.root}.url`
      ], {
        encoding: "utf8"
      });

      assert.equal(remote.trim().replace(/\.git$/, ""), repository.url);
    }

    for (const file of project.files) {
      const name = `projects/${project.id}/${file.target}`;

      if (file.kind === "document") {
        assert.equal(catalog.get(name)?.projectName, project.text, name);
      } else {
        assert.deepEqual(fs.readFileSync(path.join(root, name)), fs.readFileSync(file.source), name);
      }
    }
  }

  assert.ok(catalog.has("projects/flow-talk/index.md"));
  assert.ok(catalog.has("projects/flow-talk/web/index.md"));
  assert.ok(catalog.has("projects/flow-talk/server/index.md"));
  assert.ok(fs.existsSync(path.join(root, "projects/flow-talk/server/docs/openapi.json")));
});

test("项目页面中的站内文档、附件和章节定位均有实际目标", () => {
  const pages = new Map();

  for (const doc of documents) {
    if (!doc.relative.startsWith("projects/")) {
      continue;
    }

    const key = doc.relative.replace(/\.md$/, ".html");

    const html = fs.readFileSync(path.join(root, key), "utf8");

    const ids = new Set(Array.from(html.matchAll(/\sid="([^"]+)"/g), match => {
      return match[1];
    }));

    pages.set(key, {
      html,
      ids,
      url: doc.url
    });
  }

  // 映射表完成后再检查，防止跨项目或指向后续章节的链接被判为缺失。
  for (const {
    html, url
  } of pages.values()) {
    const links = html.matchAll(/<(?:a|img)\s[^>]*?\b(?:href|src)="([^"]+)"/g);

    for (const match of links) {
      const target = new URL(match[1], site + url);

      if (target.origin === site && target.pathname.startsWith("/projects/")) {
        const pathname = decodeURIComponent(target.pathname.slice(1));

        const key = pathname.endsWith("/") ? `${pathname}index.html` : pathname;

        const page = pages.get(key);

        const location = `${url} → ${match[1]}`;

        assert.ok(page || fs.statSync(path.join(root, key), {
          throwIfNoEntry: false
        })?.isFile(), location);

        if (page && target.hash) {
          const anchor = decodeURIComponent(target.hash.slice(1));

          assert.ok(page.ids.has(anchor), location);
        }
      }
    }
  }
});
