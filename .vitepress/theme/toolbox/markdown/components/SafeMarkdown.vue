<script lang="ts">

/** 在独立容器中显示受限的 Markdown 预览。 */
import {
  defineComponent,
  h
} from "vue";

import {
  renderMarkdown
} from "../utils/safe-markdown.ts";

export default defineComponent({
  name: "SafeMarkdown",
  props: {
    markdown: {
      type: String,
      required: true
    }
  },

  /**
   * 把受限解析器生成的节点挂在预览容器中，避免直接插入原始 HTML。
   * @param props 当前 Markdown 文本，随编辑器输入同步更新。
   * @returns 根据最新输入生成预览节点的渲染函数。
   */
  setup(props) {
    return () => {
      return h("div", {
        class: "tool-markdown-content"
      }, renderMarkdown(props.markdown));
    };
  }
});
</script>
