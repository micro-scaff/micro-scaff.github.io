<script setup lang="ts">
import { computed } from "vue";
import { useData, withBase } from "vitepress";

const { page } = useData();
const section = computed(() => {
  const [root, project] = page.value.relativePath.split('/');
  if (root === 'micro-tools') return { label: '工具与组件', href: '/micro-tools/components.html' };
  if (root === 'learn') return { label: '学习笔记', href: '/learn/Composition%20API.html' };
  if (root === 'projects' && project) return { label: '项目实践', href: `/projects/${project}/` };
  return null;
});
</script>

<template>
  <nav class="doc-breadcrumb" aria-label="面包屑导航">
    <ol>
      <li><a :href="withBase('/')">首页</a></li>
      <li v-if="section"><span aria-hidden="true">/</span><a :href="withBase(section.href)">{{ section.label }}</a></li>
      <li><span aria-hidden="true">/</span><span aria-current="page">{{ page.title }}</span></li>
    </ol>
  </nav>
</template>
