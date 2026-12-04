<script setup lang="ts">
import { withBase } from "vitepress";
</script>

<template>
  <div class="hero-logo">
    <div class="hero-logo-aura" aria-hidden="true" />
    <div class="hero-logo-orbit hero-logo-orbit-outer" aria-hidden="true" />
    <div class="hero-logo-orbit hero-logo-orbit-inner" aria-hidden="true" />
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
  perspective: 800px;
}

.hero-logo-aura {
  position: absolute;
  inset: -8%;
  z-index: -1;
  border-radius: 50%;
  background: conic-gradient(from 45deg, #2563eb55, #22d3ee44, #8b5cf655, #2563eb55);
  filter: blur(28px);
  opacity: 0.65;
  animation: logo-aura 6s ease-in-out infinite;
}

.hero-logo-orbit {
  position: absolute;
  inset: 0;
  border: 1px solid rgb(96 165 250 / 35%);
  border-radius: 50%;
  pointer-events: none;
}

.hero-logo-orbit::before {
  position: absolute;
  inset: -2px;
  border-radius: inherit;
  padding: 2px;
  background: conic-gradient(from 0deg, transparent 35%, #38bdf8 65%, #a78bfa 85%, transparent);
  content: "";
  mask: linear-gradient(#fff 0 0) content-box exclude, linear-gradient(#fff 0 0);
}

.hero-logo-orbit::after {
  position: absolute;
  top: 14%;
  left: 14%;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #38bdf8;
  box-shadow: 0 0 10px #38bdf8, 0 0 22px #38bdf8;
  content: "";
}

.hero-logo-orbit-outer {
  animation: logo-orbit-outer 12s linear infinite;
}

.hero-logo-orbit-inner {
  inset: 4%;
  border-color: rgb(167 139 250 / 35%);
  animation: logo-orbit-inner 16s linear infinite;
}

.hero-logo-orbit-inner::after {
  background: #a78bfa;
  box-shadow: 0 0 10px #a78bfa, 0 0 22px #a78bfa;
}

.hero-logo-core {
  position: absolute;
  inset: 16%;
  border: 5px solid var(--ms-surface);
  border-radius: 25%;
  background: var(--ms-surface);
  box-shadow: 0 20px 48px rgb(37 99 235 / 20%), 0 0 0 1px rgb(96 165 250 / 25%);
  animation: logo-float 6s ease-in-out infinite;
}

.hero-logo-core img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  object-fit: cover;
}

.hero-logo-toggle {
  display: inline-flex;
  position: absolute;
  bottom: -28px;
  left: 50%;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
  padding: 4px 10px;
  border: 1px solid var(--ms-border);
  border-radius: 20px;
  background: var(--ms-surface);
  color: var(--vp-c-text-2);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  transform: translateX(-50%);
}

.hero-logo-toggle:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.hero-logo-toggle:focus-visible {
  outline: 3px solid var(--vp-c-brand-1);
  outline-offset: 3px;
}

.is-paused *,
.is-paused *::before,
.is-paused *::after {
  animation-play-state: paused;
}

@keyframes logo-float {
  0%, 100% { transform: translateY(4px) rotateX(5deg) rotateY(-8deg); }
  50% { transform: translateY(-10px) rotateX(-5deg) rotateY(8deg); }
}

@keyframes logo-orbit-outer {
  from { transform: rotateX(62deg) rotateY(-18deg) rotateZ(0deg); }
  to { transform: rotateX(62deg) rotateY(-18deg) rotateZ(360deg); }
}

@keyframes logo-orbit-inner {
  from { transform: rotateX(-56deg) rotateY(32deg) rotateZ(360deg); }
  to { transform: rotateX(-56deg) rotateY(32deg) rotateZ(0deg); }
}

@keyframes logo-aura {
  0%, 100% { opacity: 0.45; transform: scale(0.9) rotate(0deg); }
  50% { opacity: 0.8; transform: scale(1.08) rotate(30deg); }
}

@media (prefers-reduced-motion: reduce) {
  .hero-logo *,
  .hero-logo *::before,
  .hero-logo *::after {
    animation: none;
  }

  .hero-logo-orbit-outer { transform: rotateX(62deg) rotateY(-18deg); }
  .hero-logo-orbit-inner { transform: rotateX(-56deg) rotateY(32deg); }
  .hero-logo-toggle { display: none; }
}
</style>
