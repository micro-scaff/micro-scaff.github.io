<script setup lang="ts">
import { withBase } from "vitepress";
</script>

<template>
  <div class="hero-logo">
    <div class="hero-logo-aura" aria-hidden="true" />
    <div class="hero-logo-frame" aria-hidden="true" />
    <div class="hero-logo-core">
      <img :src="withBase('/logo.png')" alt="Micro Scaff" width="220" height="220" />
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
  inset: 7%;
  padding: 4px;
  border: 1px solid var(--ms-border);
  border-radius: 22%;
  background: var(--ms-surface);
  box-shadow: var(--ms-shadow-popover);
}

.hero-logo-core img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  object-fit: cover;
}

@media (max-width: 639px) {
  .hero-logo-core {
    padding: 2px;
  }
}
</style>
