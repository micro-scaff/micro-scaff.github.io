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

import "./style.css";
import "./navigation.css";
import "./reading.css";

export default {
  extends: DefaultTheme,
  Layout,

  /**
   * 在 VitePress 渲染正文前注册构建插件生成的附件组件。
   * @param context VitePress 提供的应用上下文。
   * @returns {void} 无返回值
   */
  enhanceApp(context): void {
    context.app.component("SourcePreview", SourcePreview);
  }
} satisfies Theme;
