/**
 * 使用 Vue 预设检查独立 CSS 和单文件组件中的样式。
 */
export default {
  extends: [
    "@mt-kit/stylelint-config/vue"
  ],
  rules: {

    // 只约束声明块内部的顺序。预设会把媒体查询移动到基础规则之前，导致同等优先级的移动端覆盖失效。
    "order/order": [
      "dollar-variables",
      "custom-properties",
      "declarations"
    ]
  },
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
