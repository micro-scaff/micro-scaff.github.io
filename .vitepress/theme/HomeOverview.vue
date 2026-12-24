<script setup lang="ts">

/**
 * 首页概览：组合知识分类、精选内容、最近更新与个人阅读入口。
 * 文档信息来自生成目录，个人阅读状态由浏览器恢复，避免把本地偏好写入静态页面。
 */
import {
  computed
} from "vue";

import {
  withBase
} from "vitepress";

import UiIcon from "./UiIcon.vue";
import {
  clampProgress
} from "./reading-model";
import homepage from "../generated/homepage.json";
import {
  visibleDocuments,
  visibleDocumentUrls
} from "./document-catalog";
import {
  useReadingState
} from "./reading-state";

const {
  recent, bookmarks, removeBookmark, resumeUrl
} = useReadingState();

const recentPreview = computed(() => {
  return recent.value.filter(record => {
    return visibleDocumentUrls.has(record.url);
  }).slice(0, 3);
});

const bookmarkPreview = computed(() => {
  return bookmarks.value.filter(record => {
    return visibleDocumentUrls.has(record.url);
  }).slice(0, 3);
});

/**
 * 使用上海时区格式化首页日期，避免服务端与客户端日期不一致。
 * @param date 构建时记录的更新时间。
 * @returns 中文本地化日期。
 */
const formatDate = (date: string): string => {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(date));
};

const entries = [
  {
    icon: "tools",
    title: "工具与组件",
    description: "组件库、工具函数与工程配置，沉淀可复用的开发能力。",
    link: "/micro-tools/components.html",
    section: "micro-tools"
  },
  {
    icon: "book",
    title: "学习笔记",
    description: "从前端基础到工程化实践，系统记录技术知识与经验。",
    link: "/learn/Composition%20API.html",
    section: "learn"
  },
  {
    icon: "project",
    title: "项目实践",
    description: "查看即时通讯、桌面工具、跨端应用和网站模板的开发与部署文档。",
    link: "/projects/flow-talk/",
    section: "projects"
  }
].map(entry => {
  const docs = visibleDocuments.filter(doc => {
    return doc.section === entry.title;
  });

  return {
    ...entry,
    count: docs.length,
    link: docs.find(doc => {
      return doc.url === entry.link;
    })?.url
      ?? docs[0]?.url
      ?? `/document-center/?section=${entry.section}`
  };
});

const topics = [
  {
    title: "AI Agent",
    icon: "agent",
    relative: "learn/Agent 智能体.md"
  },
  {
    title: "框架生态",
    icon: "layers",
    relative: "micro-tools/packages-vue/vue-components.md"
  },
  {
    title: "工程化",
    icon: "tools",
    relative: "learn/Webpack.md"
  }
].flatMap(topic => {
  const doc = visibleDocuments.find(doc => {
    return doc.relative === topic.relative;
  });

  return doc ? [
    {
      ...topic,
      link: doc.url
    }
  ] : [];
});
</script>

<template>
  <div class="home-overview">
    <section aria-labelledby="home-explore-title">
      <div class="home-section-heading">
        <div>
          <p class="home-eyebrow">
            探索知识库
          </p>
          <h2 id="home-explore-title">
            常用知识分类
          </h2>
        </div>
        <a
          class="home-section-more"
          :href="withBase('/document-center/')"
        >
          全部文档 <UiIcon
            name="arrow"
            :size="16"
          />
        </a>
      </div>
      <div class="home-map">
        <a
          v-for="(entry, index) in entries"
          :key="entry.section"
          :href="withBase(entry.link)"
          class="home-map-card"
          :aria-labelledby="`home-entry-${index}`"
        >
          <div
            class="home-card-top"
            aria-hidden="true"
          >
            <span class="home-category-marker">
              <UiIcon :name="entry.icon" />
            </span>
            <UiIcon
              class="home-card-arrow"
              name="arrow"
            />
          </div>
          <h3 :id="`home-entry-${index}`">
            {{ entry.title }}
          </h3>
          <p>{{ entry.description }}</p>
          <span class="home-card-meta">
            <strong>{{ entry.count }}</strong> 篇文档
          </span>
        </a>
      </div>
      <div
        v-if="topics.length > 0"
        class="home-topic-bar"
      >
        <span class="home-topic-label">
          技术专题
        </span>
        <a
          v-for="topic in topics"
          :key="topic.link"
          :href="withBase(topic.link)"
          class="home-topic-link"
        >
          <UiIcon
            :name="topic.icon"
            :size="16"
          />
          {{ topic.title }}
        </a>
      </div>
    </section>

    <section
      class="home-personal"
      aria-labelledby="home-personal-title"
    >
      <div class="home-section-heading">
        <div>
          <p class="home-eyebrow">
            本机阅读记录
          </p>
          <h2 id="home-personal-title">
            我的阅读
          </h2>
        </div>
        <p class="home-personal-hint">
          收藏和进度仅保存在当前浏览器。
        </p>
      </div>
      <div class="home-reading-grid home-personal-grid">
        <section
          class="home-reading-panel"
          aria-labelledby="continue-title"
        >
          <div class="home-reading-heading personal-heading">
            <UiIcon name="clock" />
            <h3 id="continue-title">
              继续阅读
            </h3>
            <a
              class="home-section-more"
              :href="withBase('/document-center/?view=recent')"
            >
              查看记录 <UiIcon
                name="arrow"
                :size="16"
              />
            </a>
          </div>
          <div
            v-if="recentPreview.length === 0"
            class="home-personal-empty"
          >
            <span class="home-personal-empty-icon">
              <UiIcon
                name="book"
                :size="24"
              />
            </span>
            <p>还没有阅读记录</p>
            <span>打开文档后，会自动保存你的阅读进度。</span>
            <a
              :href="withBase('/document-center/')"
              class="home-section-more"
            >
              浏览文档 <UiIcon
                name="arrow"
                :size="16"
              />
            </a>
          </div>
          <a
            v-for="record in recentPreview"
            :key="record.url"
            :href="withBase(resumeUrl(record.url))"
            class="home-document-link home-resume-link"
          >
            <UiIcon
              name="file"
              :size="19"
            />
            <span class="home-document-copy">
              <span class="home-document-title">
                {{ record.title }}
              </span>
              <span class="home-document-section">
                {{ record.section }}
              </span>
              <span class="home-progress-row">
                <progress
                  max="100"
                  :value="clampProgress(record.progress)"
                  :aria-label="`${record.title}阅读进度`"
                ></progress>
                <span class="home-progress-number">
                  {{ clampProgress(record.progress) }}%
                </span>
              </span>
            </span>
            <UiIcon
              name="arrow"
              :size="16"
            />
          </a>
        </section>
        <section
          class="home-reading-panel"
          aria-labelledby="bookmarks-title"
        >
          <div class="home-reading-heading personal-heading">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M6 4h12v16l-6-4-6 4z" />
            </svg>
            <h3 id="bookmarks-title">
              我的收藏
            </h3>
            <a
              class="home-section-more"
              :href="withBase('/document-center/?view=bookmarks')"
            >
              查看收藏 <UiIcon
                name="arrow"
                :size="16"
              />
            </a>
          </div>
          <div
            v-if="bookmarkPreview.length === 0"
            class="home-personal-empty"
          >
            <span class="home-personal-empty-icon">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M6 4h12v16l-6-4-6 4z" />
              </svg>
            </span>
            <p>收藏重点资料</p>
            <span>在文档中点击收藏，稍后就能快速找到。</span>
          </div>
          <div
            v-for="record in bookmarkPreview"
            :key="record.url"
            class="home-bookmark-item"
          >
            <a
              :href="withBase(record.url)"
              class="home-document-link"
            >
              <UiIcon
                name="file"
                :size="19"
              />
              <span class="home-document-copy">
                <span class="home-document-title">
                  {{ record.title }}
                </span>
                <span class="home-document-section">
                  {{ record.section }}
                </span>
              </span>
            </a>
            <button
              type="button"
              :aria-label="`取消收藏 ${record.title}`"
              title="取消收藏"
              class="home-bookmark-remove"
              @click="removeBookmark(record.url)"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
        </section>
      </div>
    </section>

    <div class="home-reading-grid home-discovery-grid">
      <section
        class="home-reading-panel"
        aria-labelledby="featured-title"
      >
        <div class="home-reading-heading">
          <UiIcon name="book" /><h2 id="featured-title">
            精选文档
          </h2><span>推荐阅读</span>
        </div>
        <a
          v-for="(doc, index) in homepage.featured"
          :key="doc.url"
          :href="withBase(doc.url)"
          class="home-document-link"
        >
          <span
            class="home-document-number"
            aria-hidden="true"
          >
            {{ String(index + 1).padStart(2, '0') }}
          </span>
          <span class="home-document-copy">
            <span class="home-document-title">
              {{ doc.title }}
            </span><span class="home-document-section">
              {{ doc.section }}
            </span>
          </span>
          <UiIcon
            name="arrow"
            :size="16"
          />
        </a>
        <p
          v-if="homepage.featured.length === 0"
          class="home-document-empty"
        >
          精选文档正在整理中。
        </p>
      </section>
      <section
        class="home-reading-panel"
        aria-labelledby="recent-title"
      >
        <div class="home-reading-heading">
          <UiIcon name="clock" /><h2 id="recent-title">
            最近更新
          </h2><span>源文档提交记录</span>
        </div>
        <a
          v-for="doc in homepage.recent"
          :key="doc.url"
          :href="withBase(doc.url)"
          class="home-document-link"
        >
          <UiIcon
            name="file"
            :size="18"
          />
          <span class="home-document-copy">
            <span class="home-document-title">
              {{ doc.title }}
            </span><span class="home-document-section">
              {{ doc.section }}
            </span>
          </span>
          <time
            v-if="doc.updated"
            :datetime="doc.updated"
          >
            {{ formatDate(doc.updated) }}
          </time>
        </a>
        <p
          v-if="homepage.recent.length === 0"
          class="home-document-empty"
        >
          暂无可用的文档更新记录。
        </p>
      </section>
    </div>

    <section
      class="home-toolbox"
      aria-labelledby="home-toolbox-title"
    >
      <span class="home-toolbox-icon">
        <UiIcon
          name="tools"
          :size="26"
        />
      </span>
      <div class="home-toolbox-copy">
        <h2 id="home-toolbox-title">
          开发者工具箱
        </h2>
        <p>JSON 格式化、日期时间、颜色转换、文本处理等常用工具，直接在浏览器使用。</p>
      </div>
      <a
        class="home-section-more"
        :href="withBase('/developer-tools/')"
      >
        打开工具箱 <UiIcon
          name="arrow"
          :size="16"
        />
      </a>
    </section>

    <section
      class="home-about"
      aria-labelledby="home-about-title"
    >
      <h2 id="home-about-title">
        让经验成为下一次的起点。
      </h2>
      <div>
        <p>Micro Scaff 是一个从真实代码仓库持续生长的工程知识库，聚合前端工具、学习笔记、全栈项目和 AI Agent 实践，方便查找、复用和继续补充。</p>
        <ul
          class="home-principles"
          aria-label="知识库建设目标"
        >
          <li>可复用的工具</li>
          <li>可追溯的经验</li>
          <li>可验证的实践</li>
        </ul>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home-section-more {
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  min-height: var(--ms-form-compact-height, 32px);
  line-height: var(--ms-form-line-height, 20px);
  font-size: 13px;
  font-weight: 550;
  text-decoration: none;
  white-space: nowrap;
  color: var(--vp-c-brand-1);
  gap: 6px;
}

.home-section-more svg {
  flex: none;
}

.home-section-more:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.home-section-more:focus-visible,
.home-topic-link:focus-visible,
.home-bookmark-remove:focus-visible {
  border-radius: var(--ms-form-radius, 8px);
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.home-card-meta strong {
  font-size: 17px;
  font-weight: 650;
  color: var(--vp-c-text-1);
}

.home-topic-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
}

.home-topic-label {
  margin-right: 4px;
  font-size: 13px;
  font-weight: 550;
  color: var(--vp-c-text-2);
}

.home-topic-link {
  display: inline-flex;
  align-items: center;
  padding: 4px var(--ms-form-padding, 12px);
  border: 1px solid var(--ms-border);
  border-radius: var(--ms-form-radius, 8px);
  background: var(--ms-surface);
  min-height: var(--ms-form-compact-height, 32px);
  line-height: var(--ms-form-line-height, 20px);
  font-size: 13px;
  color: var(--vp-c-text-1);
  transition:
    color 180ms ease,
    border-color 180ms ease;
  gap: 6px;
}

.home-topic-link svg {
  flex: none;
  color: var(--vp-c-brand-1);
}

.home-topic-link:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.home-personal {
  margin-top: 44px;
}

.home-overview .home-personal-grid {
  margin-top: 0;
}

.personal-heading {
  flex-wrap: wrap;
}

.home-reading-heading {
  min-height: var(--ms-form-compact-height, 32px);
  gap: 8px;
}

.home-reading-heading > svg {
  flex: none;
}

.home-reading-heading :is(h2, h3) {
  line-height: 1.5;
  font-size: 18px;
}

.personal-heading h3 {
  flex: 1;
  min-width: 0;
  font-weight: 650;
}

.home-personal-empty {
  display: flex;
  flex-direction: column;
  align-items: center;

  /* 两个个人阅读面板的空态从同一位置开始，是否有操作链接不影响图标和说明的对齐。 */
  justify-content: flex-start;
  padding: 16px 8px;
  min-height: 176px;
  text-align: center;
  gap: 8px;
}

.home-personal-empty-icon,
.home-toolbox-icon {
  display: grid;
  flex: none;
  border-radius: var(--ms-radius-md, 10px);
  background: var(--vp-c-brand-soft);
  width: 44px;
  height: 44px;
  color: var(--vp-c-brand-1);
  place-items: center;
}

.home-personal-empty p {
  margin-top: 4px;
  font-size: 14px;
  font-weight: 550;
  color: var(--vp-c-text-1);
}

.home-personal-empty > span:not(.home-personal-empty-icon) {
  line-height: 1.6;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.home-progress-row {
  display: flex;
  align-items: center;
  margin-top: 3px;
  min-width: 0;
  gap: 8px;
}

.home-progress-row progress {
  flex: 1;
  border: 0;
  border-radius: 6px;
  background-color: var(--ms-surface-muted);
  width: 100%;
  min-width: 0;
  height: 5px;
  appearance: none;
  accent-color: var(--vp-c-brand-1);
}

.home-progress-row progress::-webkit-progress-bar {
  border-radius: 6px;
  background: var(--ms-surface-muted);
}

.home-progress-row progress::-webkit-progress-value {
  border-radius: 6px;
  background: var(--vp-c-brand-1);
}

.home-progress-row progress::-moz-progress-bar {
  border-radius: 6px;
  background: var(--vp-c-brand-1);
}

.home-progress-number {
  font-size: 12px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  color: var(--vp-c-text-2);
}

.home-personal-grid .home-document-link {
  flex-wrap: nowrap;
  min-width: 0;
}

/* 编号和文档图标使用相同的 20px 前导槽，左右列表标题起点一致。 */
.home-document-link > :is(svg:first-child, .home-document-number) {
  flex: 0 0 20px;
  width: 20px;
  text-align: center;
}

.home-document-link > svg:first-child {
  height: 20px;
}

.home-bookmark-item {
  display: flex;
  align-items: center;
  border-top: 1px solid var(--ms-border);
  min-width: 0;
  gap: 8px;
}

.home-bookmark-item .home-document-link {
  flex: 1;
  border-top: 0;
  min-width: 0;
}

.home-bookmark-remove {
  display: inline-grid;
  flex: none;
  border-radius: var(--ms-form-radius, 8px);
  width: var(--ms-form-compact-height, 32px);
  height: var(--ms-form-compact-height, 32px);
  cursor: pointer;
  color: var(--vp-c-text-2);
  place-items: center;
}

.home-bookmark-remove:hover {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.home-toolbox {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  margin-top: 24px;
  padding: 20px;
  border: 1px solid var(--ms-border);
  border-radius: var(--ms-radius, 12px);
  background: var(--ms-surface);
}

.home-toolbox-copy {
  flex: 1;
  min-width: 0;
}

.home-toolbox h2 {
  line-height: 1.5;
  font-size: 17px;
  font-weight: 650;
}

.home-toolbox p {
  margin-top: 6px;
  line-height: 1.6;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

@media (max-width: 639px) {
  .home-personal {
    margin-top: 32px;
  }

  .home-personal-hint {
    flex-basis: 100%;
  }

  .home-topic-link,
  .home-section-more,
  .home-bookmark-remove {
    min-height: var(--ms-form-height, 44px);
  }

  .home-bookmark-remove {
    width: var(--ms-form-height, 44px);
  }

  .home-reading-heading > span {
    margin-inline-start: 28px;
  }

  .home-document-link time {
    padding-inline-start: 32px;
  }

  .home-toolbox > .home-section-more {
    flex-basis: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .home-topic-link {
    transition: none;
  }
}
</style>
