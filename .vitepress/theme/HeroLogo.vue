<script setup lang="ts">

/** 展示首页品牌标识，使用站点基址加载图片。 */
import {
  withBase
} from "vitepress";
</script>

<template>
  <div class="hero-logo">
    <div
      class="hero-logo-aura"
      aria-hidden="true"
    ></div>
    <div
      class="hero-logo-frame"
      aria-hidden="true"
    ></div>
    <div class="hero-logo-core">
      <img
        :src="withBase('/logo.png')"
        alt="Micro Scaff"
        width="220"
        height="220"
      />
    </div>
  </div>
</template>

<style scoped>
.hero-logo {
  position: absolute;
  inset: 0;
  isolation: isolate;
}

/* 使用与顶栏一致的原创靛蓝品牌标识，减少首屏持续动画。 */
.hero-logo-aura {
  position: absolute;
  inset: -15%;
  z-index: -1;
  border-radius: 50%;
  background: radial-gradient(ellipse, var(--vp-c-brand-soft), transparent 70%);
  pointer-events: none;
}

.hero-logo-frame {
  position: absolute;
  inset: 5%;
  border: 1px solid var(--ms-brand-outline);
  border-radius: 24%;
  transform: rotate(-9deg);
  pointer-events: none;
}

.hero-logo-core {
  position: absolute;
  padding: 4px;
  border: 1px solid var(--ms-border);
  border-radius: 22%;
  box-shadow: var(--ms-shadow-popover);
  background: var(--ms-surface);
  inset: 7%;
}

.hero-logo-core img {
  display: block;
  border-radius: inherit;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

@media (max-width: 639px) {
  .hero-logo-core {
    padding: 2px;
  }
}
</style>
