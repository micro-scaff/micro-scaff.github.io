/**
 * 主题入口：继承 VitePress 默认主题，替换项目布局并注册正文源码预览组件。
 * 全局样式在这里集中引入，保证静态构建和客户端导航使用一致的外观。
 */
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
