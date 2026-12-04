<script lang="ts">
import { defineComponent, h } from 'vue';
import { renderMarkdown } from './safe-markdown.mjs';

export default defineComponent({
  name: 'SafeMarkdown',
  props: { markdown: { type: String, required: true } },
  setup(props) {
    return () => h('div', { class: 'tool-markdown-content' }, renderMarkdown(props.markdown));
  }
});
</script>
