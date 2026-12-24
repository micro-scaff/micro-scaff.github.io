<script lang="ts">
/** 在独立容器中显示受限的 Markdown 预览。 */
import { defineComponent, h } from 'vue';
import { renderMarkdown } from '../utils/safe-markdown.ts';

export default defineComponent({
  name: 'SafeMarkdown',
  props: { markdown: { type: String, required: true } },
  setup(props) {
    return () => h('div', { class: 'tool-markdown-content' }, renderMarkdown(props.markdown));
  }
});
</script>
