/**
 * 外部协作笔记同时供站点和本地 Codex 使用。只处理笔记中未随站点发布的本机技能入口，
 * 让读者能看到安装路径，同时保留 VitePress 对其他链接和实际存在的技能页面的校验。
 */
import type {
  MarkdownRenderer
} from "vitepress";

import {
  existsSync
} from "node:fs";
import path from "node:path";

const guide = "我的全局 AI 协作说明.md";

const skill = "skills/project-agent-generator/SKILL.md";

/**
 * 在 Markdown 行内解析完成后替换链接的起止标记，保留链接文本及其强调格式。
 * 只遍历已解析的链接，围栏、行内代码和图片示例中的 Markdown 原文不受影响。
 * @param markdown 当前站点的 Markdown 渲染器。
 * @returns {void} 无返回值。
 */
export function localSkillPlugin(markdown: MarkdownRenderer): void {
  markdown.core.ruler.after("inline", "local-skill", state => {
    const file: string | undefined = state.env.path;

    if (!file || path.basename(file) !== guide || path.basename(path.dirname(file)) !== "learn") {
      return;
    }

    if (existsSync(path.resolve(path.dirname(file), skill))) {
      return;
    }

    for (const block of state.tokens) {
      if (block.type !== "inline" || !block.children) {
        continue;
      }

      let localLink = false;

      for (const token of block.children) {
        if (token.type === "link_open") {
          const href = token.attrGet("href");

          localLink = href === skill || href === `./${skill}`;

          if (localLink) {
            token.hidden = true;
            token.type = "text";
            token.content = "";
          }
        } else if (localLink && token.type === "link_close") {
          token.type = "code_inline";
          token.content = `~/.codex/${skill}`;
          localLink = false;
        }
      }
    }
  });
}
