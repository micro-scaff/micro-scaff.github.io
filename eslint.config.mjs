/**
 * 用 Vue 预设检查站点源码和构建脚本，跳过子仓库和自动生成的内容。
 */
import {
  VUE
} from "@mt-kit/eslint-config";

export default [
  ...VUE,
  {
    ignores: [
      ".agents/**",
      ".vitepress/generated/**",
      "packages/**",
      "public/**",
      "src/**"
    ]
  },
  {
    files: [
      "**/*.{ts,mts,cts,vue}"
    ],
    rules: {

      // 预设要求单独声明 import type，同一模块允许再导入运行时的值。
      "no-duplicate-imports": [
        "error",
        {
          includeExports: true,
          allowSeparateTypeImports: true
        }
      ]
    }
  }
];
