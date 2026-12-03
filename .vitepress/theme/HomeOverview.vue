<script setup lang="ts">
import { withBase } from "vitepress";

const entries = [
  {
    title: "工具与组件",
    description: "从工具函数到工程配置，找到可以直接复用的开发能力。",
    meta: "@mt-kit/* · Components · Vite",
    link: "/micro-tools/components.html",
  },
  {
    title: "学习笔记",
    description: "把零散的技术经验整理成体系，让每次学习都有迹可循。",
    meta: "JavaScript · CSS · Engineering",
    link: "/learn/Composition%20API.html",
  },
  {
    title: "框架生态",
    description: "Vue、React、Lit 的组件、Hooks 与指令，连接不同技术栈的实践。",
    meta: "Vue · React · Lit",
    link: "/micro-tools/packages-vue/vue-components.html",
  },
  {
    title: "项目实践",
    description: "从客户端到服务端，在真实项目中串联接口、数据库与部署方案。",
    meta: "Web · Server · Deployment",
    link: "/projects/flow-talk/",
  },
  {
    title: "AI Agent",
    description: "记录 Agent、Skills 与工具调用，探索智能研发的工作方式。",
    meta: "Agent · Skills · Tooling",
    link: "/micro-tools/packages-agent/skills.html",
  },
];
</script>

<template>
  <div class="home-overview">
    <section aria-labelledby="home-explore-title">
      <div class="home-section-heading">
        <div>
          <p class="home-eyebrow">EXPLORE THE KNOWLEDGE BASE</p>
          <h2 id="home-explore-title">从这里开始探索</h2>
        </div>
        <p>沉淀经验，连接知识，回到实践。</p>
      </div>
      <div class="home-map">
        <a
          v-for="(entry, index) in entries"
          :key="entry.link"
          :href="withBase(entry.link)"
          class="home-map-card"
          :aria-labelledby="`home-entry-${index}`"
        >
          <div class="home-card-top" aria-hidden="true">
            <span class="home-card-number">0{{ index + 1 }}</span>
            <svg class="home-card-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <path d="M5 12h14M13 6l6 6-6 6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>
          <h3 :id="`home-entry-${index}`">{{ entry.title }}</h3>
          <p>{{ entry.description }}</p>
          <span class="home-card-meta">{{ entry.meta }}</span>
        </a>
      </div>
    </section>
    <section class="home-about" aria-labelledby="home-about-title">
      <h2 id="home-about-title">让经验成为下一次的起点。</h2>
      <div>
        <p>Micro Scaff 是一个从真实代码仓库持续生长的工程知识库，聚合前端工具、学习笔记、全栈项目和 AI Agent 实践，方便查找、复用和继续补充。</p>
        <ul class="home-principles" aria-label="知识库建设目标">
          <li>可复用的工具</li>
          <li>可追溯的经验</li>
          <li>可验证的实践</li>
        </ul>
      </div>
    </section>
  </div>
</template>
