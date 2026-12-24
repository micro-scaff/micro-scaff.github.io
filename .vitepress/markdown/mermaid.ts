/** 将 Markdown 中的 Mermaid 代码块转换为按需加载的图表组件。 */
import type {
  MarkdownRenderer
} from "vitepress";

const mermaidComponentPath = "@docs-config/markdown/MermaidDiagram.vue";

/**
 * 仅检查围栏声明中的语言字段，允许附带空格分隔的其他选项。
 * @param info 围栏开头的原始声明。
 * @returns 声明的语言为 Mermaid 时返回 true，忽略大小写。
 */
function isMermaidFence(info: string): boolean {
  return info.trim().split(/\s+/, 1)[0].toLowerCase() === "mermaid";
}

/**
 * 把 Mermaid fenced code block 转成 Vue 组件。
 *
 * 保留其它代码块原有的 Shiki 高亮行为，只处理语言名完全等于 mermaid 的
 * 代码块。源码先进行 URI 编码，避免引号、尖括号和换行破坏生成的 Vue 模板。
 * @param markdown 当前页面使用的 Markdown 渲染器。
 * @returns {void} 无返回值。
 */
export function mermaidMarkdownPlugin(markdown: MarkdownRenderer): void {
  const renderFence = markdown.renderer.rules.fence;

  // 只给实际包含 Mermaid 的页面注入局部组件导入。普通 Markdown 不会加载
  // MermaidDiagram，也不再依赖主题 enhanceApp 的全局组件注册。
  markdown.core.ruler.after("block", "mermaid-component-import", state => {
    if (state.tokens.every(token => {
      return (
        !(token.type === "fence" && isMermaidFence(token.info))
      );
    })) {
      return;
    }

    const importToken = new state.Token("html_block", "", 0);

    importToken.content = [
      "<script setup lang=\"ts\">",
      `import MermaidDiagram from "${mermaidComponentPath}";`,
      "</script>",
      ""
    ].join("\n");
    state.tokens.unshift(importToken);
  });

  /**
   * 渲染图表组件，同时让原来的高亮器继续处理普通代码。
   * @param tokens 页面块级节点。
   * @param index 当前代码围栏的下标。
   * @param options 当前 Markdown 渲染配置。
   * @param environment 当前页面的渲染上下文。
   * @param self Markdown 默认渲染器。
   * @returns 图表组件标签或普通代码块 HTML。
   */
  markdown.renderer.rules.fence = (tokens, index, options, environment, self) => {
    const token = tokens[index];

    if (!isMermaidFence(token.info)) {
      return renderFence
        ? renderFence(tokens, index, options, environment, self)
        : self.renderToken(tokens, index, options);
    }

    const source = encodeURIComponent(token.content.trim());

    return `<MermaidDiagram source="${source}" />\n`;
  };
}
