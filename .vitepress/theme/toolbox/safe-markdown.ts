/**
 * 安全 Markdown 预览：将解析结果转为受控 Vue 节点，原始 HTML 只作为文本展示。
 * 外链和图片不主动加载，避免临时笔记预览意外请求第三方资源。
 */
import type {
  VNode,
  VNodeChild
} from "vue";
import {
  h
} from "vue";

import type {
  MarkedToken,
  Token,
  Tokens
} from "marked";
import {
  marked
} from "marked";

import {
  MAX_MARKDOWN_LENGTH
} from "./utilities.ts";

/**
 * 解析 Markdown，只输出允许的 Vue 节点，原始 HTML 作为文本显示。
 * @param markdown 待预览的正文。
 * @returns 预览节点，超长或解析失败时返回错误提示节点。
 */
function renderMarkdown(markdown: string): VNodeChild[] {
  if (markdown.length > MAX_MARKDOWN_LENGTH) {
    return [
      h("p", {
        class: "tool-markdown-error"
      }, "内容超过预览限制。")
    ];
  }

  try {
    return renderTokens(marked.lexer(markdown, {
      gfm: true,
      breaks: false
    }));
  } catch {
    return [
      h("p", {
        class: "tool-markdown-error"
      }, "Markdown 内容无法预览，请检查嵌套格式。")
    ];
  }
}

/**
 * 将标记逐层转换成安全的语义节点，限制递归深度。
 * @param tokens Marked 内置词法分析器返回的标记。
 * @param depth 当前嵌套深度，根节点为零。
 * @returns 文本和 Vue 子节点数组。
 */
function renderTokens(tokens: Token[], depth = 0): VNodeChild[] {
  if (depth > 50) {
    return [
      "（内容嵌套层级过多）"
    ];
  }

  /**
   * 渲染内联子节点，纯文本标记直接返回原文。
   * @param token 带正文或子标记的节点。
   * @returns 子节点或文本内容。
   */
  const children = (token: Pick<Tokens.Text, "text" | "tokens">): VNodeChild[] | string => {
    return (token.tokens?.length ? renderTokens(token.tokens, depth + 1) : (token.text || ""));
  };

  /**
   * 限制表格单元格的标签和对齐方式。
   * @param tag 表头或内容单元格。
   * @param data 表格单元格数据。
   * @returns 带安全对齐样式的单元格节点。
   */
  const cell = (tag: "th" | "td", data: Tokens.TableCell): VNode => {
    const {
      align
    } = data;

    const textAlign = align && [
      "left",
      "center",
      "right"
    ].includes(align) ? align : undefined;

    return h(tag, {
      style: {
        textAlign
      }
    }, children(data));
  };

  // 预览只启用内置标记，不注册自定义扩展。
  return (tokens as MarkedToken[]).map(token => {
    switch (token.type) {
      case "space": {
        return null;
      }
      case "heading": {
        return h(`h${Math.min(6, token.depth + 1)}`, {
          class: "tool-md-heading",
          "data-depth": token.depth
        }, children(token));
      }
      case "paragraph": {
        return h("p", children(token));
      }
      case "text":
      case "escape": {
        return children(token);
      }
      case "strong": {
        return h("strong", children(token));
      }
      case "em": {
        return h("em", children(token));
      }
      case "del": {
        return h("del", children(token));
      }
      case "codespan": {
        return h("code", token.text);
      }
      case "code": {
        return h("pre", [
          h("code", token.text)
        ]);
      }
      case "br": {
        return h("br");
      }
      case "hr": {
        return h("hr");
      }
      case "blockquote": {
        return h("blockquote", renderTokens(token.tokens, depth + 1));
      }
      case "list": {
        return h(token.ordered ? "ol" : "ul", token.ordered ? {
          start: token.start
        } : {}, token.items.map(item => {
          return h("li", [
            item.task ? h("span", {
              class: "tool-md-task",
              role: "img",
              "aria-label": item.checked ? "已完成" : "未完成"
            }, item.checked ? "☑ " : "☐ ") : null,
            ...renderTokens(item.tokens, depth + 1)
          ]);
        }));
      }
      case "table": {
        const header = token.header.map(data => {
          return cell("th", data);
        });

        const rows = token.rows.map(row => {
          return h("tr", row.map(data => {
            return cell("td", data);
          }));
        });

        const table = h("table", [
          h("thead", [
            h("tr", header)
          ]),
          h("tbody", rows)
        ]);

        return h("div", {
          class: "tool-md-table"
        }, [
          table
        ]);
      }
      case "link": {

        // 正文中的地址仅用于标题提示，避免导航或加载外部内容。
        return h("span", {
          class: "tool-md-link",
          title: token.href
        }, children(token));
      }
      case "image": {
        return h("span", {
          class: "tool-md-image",
          title: token.href
        }, `[图片：${token.text || "无替代文字"}]`);
      }
      case "html": {
        return h(token.block ? "pre" : "code", {
          class: "tool-md-raw"
        }, token.text || token.raw);
      }
      default: {
        return ("text" in token && token.text) || token.raw || "";
      }
    }
  });
}

export { renderMarkdown };
