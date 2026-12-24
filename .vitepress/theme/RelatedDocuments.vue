<script setup lang="ts">

/** 根据双向链接、所在目录和标题关键词为当前文章推荐相关文档。 */
import {
  computed
} from "vue";

import {
  useData,
  withBase
} from "vitepress";

import UiIcon from "./UiIcon.vue";
import {
  documents,
  visibleDocuments,
  findDocument
} from "./document-catalog";
import type {
  CatalogDocument
} from "./document-catalog";

const {
  page
} = useData();

const current = computed(() => {
  return findDocument(page.value.relativePath);
});

const common = new Set([
  "的",
  "与",
  "和",
  "及",
  "以及",
  "使用",
  "学习",
  "记录",
  "指南",
  "文档",
  "实现",
  "一个",
  "介绍",
  "常用",
  "项目",
  "方法",
  "基本",
  "the",
  "and",
  "for",
  "readme",
  "docs"
]);

/**
 * 提取标题和文件名中的有效关键词，过滤常见词及纯数字。
 * @param doc 待计算关联度的文档。
 * @returns 去重后的中文相邻字对与英文单词集合。
 */
function terms(doc: CatalogDocument): Set<string> {
  const text = `${doc.title} ${doc.relative.split("/").pop()?.replace(/\.md$/i, "") ?? ""}`.normalize("NFKC").toLocaleLowerCase("zh-CN");

  // 中文按相邻两字切分，英文保留单词，避免浏览器分词差异造成水合不一致。
  const segments = (text.match(/[a-z\d]+|\p{Script=Han}+/gu) || []).flatMap(part => {
    if (!(/^\p{Script=Han}/u).test(part)) {
      return part.replace(/([a-z]{3,})\d+$/, "$1");
    }

    const characters = [
      ...part
    ];

    return characters.slice(0, -1).map((character, index) => {
      return character + characters[index + 1];
    });
  });

  return new Set(segments.filter(term => {
    return term.length >= 2 && !common.has(term) && !(/^\d+$/).test(term);
  }));
}

const cachedTerms = new Map(documents.map(doc => {
  return [
    doc.url,
    terms(doc)
  ];
}));

const related = computed(() => {
  const doc = current.value;

  if (!doc) {
    return [];
  }

  const ownTerms = cachedTerms.get(doc.url) || new Set<string>();

  const ownFolder = doc.relative.split("/").slice(0, -1);

  const candidates = visibleDocuments.filter(candidate => {
    return candidate.url !== doc.url;
  }).map(candidate => {
    const directlyLinked = doc.relatedUrls?.includes(candidate.url) ?? false;

    const linksBack = candidate.relatedUrls?.includes(doc.url) ?? false;

    const sameSection = candidate.section === doc.section;

    if (!sameSection && !directlyLinked && !linksBack) {
      return {
        candidate,
        score: -1
      };
    }

    const otherTerms = cachedTerms.get(candidate.url) || new Set<string>();

    const shared = [
      ...ownTerms
    ].filter(term => {
      return otherTerms.has(term);
    }).length;

    const otherFolder = candidate.relative.split("/").slice(0, -1);

    let depth = 0;

    while (ownFolder[depth] !== undefined && ownFolder[depth] === otherFolder[depth]) {
      depth++;
    }

    const score = (directlyLinked ? 160 : 0) + (linksBack ? 100 : 0) + (sameSection ? 8 : 0) + Math.max(0, depth - 1) * 18 + shared * 12;

    return {
      candidate,
      score
    };
  }).filter(item => {
    return item.score >= 0;
  });

  candidates.sort((a, b) => {
    const byUpdated = (Date.parse(b.candidate.updated || "") || 0) - (Date.parse(a.candidate.updated || "") || 0);

    const byPath = a.candidate.relative < b.candidate.relative ? -1 : (a.candidate.relative > b.candidate.relative ? 1 : 0);

    return b.score - a.score || byUpdated || byPath;
  });

  return candidates.slice(0, 4).map(item => {
    return item.candidate;
  });
});
</script>

<template>
  <section
    v-if="related.length > 0"
    class="related-documents"
    aria-labelledby="related-documents-title"
  >
    <header>
      <h2 id="related-documents-title">
        <UiIcon
          name="layers"
          :size="20"
        /> 相关文档
      </h2>
      <p>基于文档链接、分类与标题推荐，继续探索相关内容。</p>
    </header>
    <div class="related-grid">
      <a
        v-for="doc in related"
        :key="doc.url"
        :href="withBase(doc.url)"
        class="related-card"
      >
        <span class="related-category">
          {{ doc.section }}
        </span>
        <span class="related-title">
          {{ doc.title }}
        </span>
        <UiIcon
          class="related-arrow"
          name="arrow"
          :size="16"
        />
      </a>
    </div>
  </section>
</template>

<style scoped>
.related-documents {
  margin-top: 32px;
  padding-top: 24px;
  border-top: 1px solid var(--ms-border, var(--vp-c-divider));
}

.related-documents header {
  margin-bottom: 16px;
}

.related-documents h2 {
  display: flex;
  align-items: center;
  line-height: 1.5;
  font-size: 18px;
  font-weight: 600;
  color: var(--vp-c-text-1);
  gap: 8px;
}

.related-documents h2 svg {
  color: var(--vp-c-brand-1);
}

.related-documents p {
  margin-top: 6px;
  line-height: 1.7;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.related-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

/* 文本与尾部箭头使用独立列：等距左右内边距，长标题换行也不会覆盖箭头。 */
.related-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: auto auto;
  align-content: center;
  align-items: center;
  padding: 12px 16px;
  border: 1px solid var(--ms-border, var(--vp-c-divider));
  border-radius: var(--ms-radius-md, 10px);
  background: var(--ms-surface, var(--vp-c-bg));
  min-width: 0;
  min-height: 88px;
  gap: 4px 12px;
}

.related-card:hover {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.related-card:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.related-category,
.related-title {
  grid-column: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.related-category {
  line-height: 1.5;
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.related-title {
  line-height: 1.6;
  font-size: 14px;
  font-weight: 500;
  color: var(--vp-c-brand-1);
}

.related-arrow {
  grid-column: 2;
  grid-row: 1 / span 2;
  justify-self: end;
  color: var(--vp-c-brand-1);
}

@media (max-width: 600px) {
  .related-grid {
    grid-template-columns: 1fr;
  }

  .related-card {
    min-height: 72px;
  }
}
</style>
