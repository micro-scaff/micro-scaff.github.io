---
title: 开发者工具箱
layout: page
sidebar: false
aside: false
search: false
pageClass: ms-developer-tools-page
head:
  - - script
    - {}
    - |
      /* 直达独立工具时提前隐藏普通工具箱，避免挂载前闪现导航和默认工具。 */
      if (new URLSearchParams(location.search).get('view') === 'standalone') {
        document.documentElement.classList.add('ms-toolbox-standalone')
      }
---

<script setup>
import DeveloperToolbox from '@docs-config/theme/DeveloperToolbox.vue'
</script>

<DeveloperToolbox />
