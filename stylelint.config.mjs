/**
 * 使用 Vue 预设检查独立 CSS 和单文件组件中的样式。
 */
export default {
  extends: [
    "@mt-kit/stylelint-config/vue"
  ],
  ignoreFiles: [
    ".agents/**",
    ".vitepress/cache/**",
    ".vitepress/dist/**",
    ".vitepress/generated/**",
    "packages/**",
    "public/**",
    "src/**"
  ]
};
