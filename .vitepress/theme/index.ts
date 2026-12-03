import type {
  Theme
} from "vitepress";

import DefaultTheme from "vitepress/theme";
import Layout from "./Layout.vue";
import SourcePreview from "./SourcePreview.vue";

// @ts-ignore
import "./style.css";
import "./navigation.css";
import "./reading.css";

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component("SourcePreview", SourcePreview);
  },
} satisfies Theme;
