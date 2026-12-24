<script setup lang="ts">

/** 按名称查找 SVG 路径，统一主题内图标的尺寸、描边和无障碍行为。 */
withDefaults(defineProps<{
  name: string;
  size?: number;
}>(), {
  size: 20
});
const paths: Record<string, string> = {
  tools: "m14 6 4 4M4 20l7-7m3-10a6 6 0 0 0-7 7l-5 5a3 3 0 0 0 4 4l5-5a6 6 0 0 0 7-7l-4 4-4-4 4-4Z",
  book: "M12 5v15M3 4c4-1 6 0 9 1 3-1 5-2 9-1v15c-4-1-6 0-9 1-3-1-5-2-9-1V4Z",
  layers: "m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5",
  project: "M3 7h18v13H3V7Zm0 0V4h7l2 3M8 12h8m-8 4h5",
  agent: "M12 3v3m-4 6h.01M16 12h.01M8 16h8M5 7h14v13H5V7ZM2 11v5m20-5v5",
  file: "M14 3H5v18h14V8l-5-5Zm0 0v5h5M8 12h8m-8 4h5",
  clock: "M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  "arrow-up-right": "M7 17 17 7M7 7h10v10",
  search: "m21 21-5-5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z",
  bookmark: "M6 4h12v17l-6-4-6 4V4Z",
  history: "M3 12a9 9 0 1 1 3 6.7M3 4v8h8m1-6v6l4 2",
  interview: "M9 4H5v17h14V4h-4M9 2h6v4H9V2Zm-1 9h8m-8 4h8",
  library: "M4 3h4v18H4V3Zm6 0h4v18h-4V3Zm6 1 4-1 4 17-4 1-4-17Z",
  link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
  check: "m4 12 5 5L20 6",
  close: "m6 6 12 12M18 6 6 18",
  focus: "M9 3H3v6m12-6h6v6m0 6v6h-6m-6 0H3v-6",
  settings: "M4 7h16M4 17h16M8 4v6m8 4v6",
  filter: "M4 5h16l-6 7v6l-4 2v-8L4 5Z"
};
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path :d="paths[name] || paths.file" />
  </svg>
</template>
