/** 定义工具卡片的显示顺序和文案，路由从同一份配置读取可用的工具标识。 */
export const tools = [
  {
    id: "json",
    name: "JSON 格式化",
    description: "美化、压缩与语法校验",
    icon: "M9 3H7a2 2 0 0 0-2 2v4a3 3 0 0 1-3 3 3 3 0 0 1 3 3v4a2 2 0 0 0 2 2h2m6-18h2a2 2 0 0 1 2 2v4a3 3 0 0 0 3 3 3 3 0 0 0-3 3v4a2 2 0 0 1-2 2h-2"
  },
  {
    id: "diff",
    name: "JSON / 代码对比",
    description: "双栏差异、逐行标记与结构对比",
    icon: "M3 4h18v16H3zM12 4v16M5.5 9h4m5 3h4m-2-2v4M5.5 15h4"
  },
  {
    id: "date",
    name: "日期时间",
    description: "秒、毫秒与本地 / UTC 时间",
    icon: "M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z"
  },
  {
    id: "color",
    name: "颜色转换",
    description: "HEX、RGB、HSL 转换与取色",
    icon: "M21 12a9 9 0 1 0-9 9h2a2 2 0 0 0 0-4h-1a2 2 0 0 1 0-4h6a2 2 0 0 0 2-1ZM7.5 11h.01M11 6.5h.01m5 2h.01M7 15h.01"
  },
  {
    id: "encoding",
    name: "编码与 URL",
    description: "编解码、URL 参数解析与编辑",
    icon: "m8 6-5 6 5 6m8-12 5 6-5 6m-2-14-4 16"
  },
  {
    id: "regex",
    name: "正则测试",
    description: "匹配位置、捕获组及标志位",
    icon: "M3 3v18h18M7 11h.01M15 4v12m-5-9 10 6m0-6-10 6"
  },
  {
    id: "markdown",
    name: "Markdown 预览",
    description: "本地记事、实时预览与文件导出",
    icon: "M3 6h18v12H3V6Zm3 9V9l3 3 3-3v6m4-5v5m-2-2 2 2 2-2"
  },
  {
    id: "common",
    name: "常用工具集",
    description: "IP 查询、DNS 查询与文本处理",
    icon: "M3 7h18v13H3zM8 7V4h8v3M3 12h18M10 11v3h4v-3"
  },
  {
    id: "api",
    name: "接口请求",
    description: "HTTP 请求调试与响应查看",
    icon: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4"
  },
  {
    id: "object-count",
    name: "图片物体计数",
    description: "自动分组计数，用不同颜色标记",
    icon: "M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M7 9.5 12 7l5 2.5v5L12 17l-5-2.5zM7 9.5l5 2.5 5-2.5M12 12v5"
  }
] as const;
