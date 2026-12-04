<script setup lang="ts">
import { withBase } from "vitepress";
import UiIcon from "./UiIcon.vue";
import homepage from "../generated/homepage.json";

const icons = ["tools", "book", "layers", "project", "agent"];
const formatDate = (date: string) => new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(date));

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
          <p class="home-eyebrow">探索知识库</p>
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
            <span class="home-category-marker"><UiIcon :name="icons[index]" /><span class="home-card-number">{{ String(index + 1).padStart(2, '0') }}</span></span>
            <UiIcon class="home-card-arrow" name="arrow" />
          </div>
          <h3 :id="`home-entry-${index}`">{{ entry.title }}</h3>
          <p>{{ entry.description }}</p>
          <span class="home-card-meta">{{ entry.meta }}</span>
        </a>
      </div>
    </section>
    <div class="home-reading-grid">
      <section class="home-reading-panel" aria-labelledby="featured-title">
        <div class="home-reading-heading"><UiIcon name="book" /><h2 id="featured-title">精选文档</h2><span>推荐阅读</span></div>
        <a v-for="(doc, index) in homepage.featured" :key="doc.url" :href="withBase(doc.url)" class="home-document-link">
          <span class="home-document-number" aria-hidden="true">{{ String(index + 1).padStart(2, '0') }}</span>
          <span class="home-document-copy"><span class="home-document-title">{{ doc.title }}</span><span class="home-document-section">{{ doc.section }}</span></span>
          <UiIcon name="arrow" :size="16" />
        </a>
        <p v-if="!homepage.featured.length" class="home-document-empty">精选文档正在整理中。</p>
      </section>
      <section class="home-reading-panel" aria-labelledby="recent-title">
        <div class="home-reading-heading"><UiIcon name="clock" /><h2 id="recent-title">最近更新</h2><span>源文档提交记录</span></div>
        <a v-for="doc in homepage.recent" :key="doc.url" :href="withBase(doc.url)" class="home-document-link">
          <UiIcon name="file" :size="18" />
          <span class="home-document-copy"><span class="home-document-title">{{ doc.title }}</span><span class="home-document-section">{{ doc.section }}</span></span>
          <time v-if="doc.updated" :datetime="doc.updated">{{ formatDate(doc.updated) }}</time>
        </a>
        <p v-if="!homepage.recent.length" class="home-document-empty">暂无可用的文档更新记录。</p>
      </section>
    </div>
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
