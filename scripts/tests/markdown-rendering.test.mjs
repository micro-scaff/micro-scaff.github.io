/** 验证发布时的本机链接兼容逻辑与多图表共享队列，测试数据只写入临时目录。 */
import {
  createMarkdownRenderer
} from "vitepress";

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  test
} from "node:test";

import {
  localSkillPlugin
} from "../../.vitepress/markdown/local-skill.ts";
import {
  enqueueDiagram
} from "../../.vitepress/markdown/mermaid-queue.ts";

test("缺少本机技能文件时仅替换指定笔记的链接，已发布文件、其他链接和代码样例保持原义", async context => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "micro-scaff-skill-"));

  context.after(() => {
    fs.rmSync(root, {
      recursive: true,
      force: true
    });
  });

  const markdown = await createMarkdownRenderer(root, {
    config: localSkillPlugin
  });

  const guide = path.join(root, "learn", "我的全局 AI 协作说明.md");

  const skill = "skills/project-agent-generator/SKILL.md";

  const link = `[**技能**](${skill})`;

  const example = [
    link,
    "[参考](./missing.md)",
    `\`${ link }\``,
    `\`\`\`md\n${ link }\n\`\`\``
  ].join("\n\n");

  const html = markdown.render(example, {
    path: guide
  });

  assert.ok(html.includes("<strong>技能</strong>"));
  assert.ok(html.includes(`~/.codex/${skill}`));
  assert.doesNotMatch(html, /href="[^"]*project-agent-generator/);
  assert.match(html, /href="[^"]*missing/);
  assert.ok(html.includes(link));
  assert.match(markdown.render(link, {
    path: path.join(root, "learn", "其他文章.md")
  }), /href="[^"]*project-agent-generator/);

  const target = path.resolve(path.dirname(guide), skill);

  fs.mkdirSync(path.dirname(target), {
    recursive: true
  });
  fs.writeFileSync(target, "# 已发布的技能");
  assert.match(markdown.render(link, {
    path: guide
  }), /href="[^"]*project-agent-generator/);
});

test("同页图表按提交次序串行渲染，单个任务失败后后续图表依然使用独立 ID", async () => {
  const events = [];

  const ids = new Set();

  const first = enqueueDiagram(async id => {
    ids.add(id);
    events.push("开始");
    await Promise.resolve();
    events.push("失败");

    throw new Error("图表内容有误");
  });

  const next = enqueueDiagram(async id => {
    ids.add(id);
    events.push("下一张");
  });

  await assert.rejects(first, /图表内容有误/);
  await next;
  assert.equal(ids.size, 2);
  assert.deepEqual(events, [
    "开始",
    "失败",
    "下一张"
  ]);
});
