<script setup>
import { computed } from 'vue'
import { appState } from '../composables/useAppState.js'

const versionTitle = computed(() => {
  const v = appState.config?.version
  return v ? `v${v}` : 'CF Server Monitor'
})
</script>

<template>
  <footer class="footer-bar">
    <div class="footer-pill glass">
      <span>Bocchi Poster Theme ·</span>
      <a
        href="https://github.com/huilang-me/CF-Server-Monitor/"
        target="_blank"
        rel="noopener noreferrer"
        :title="versionTitle"
      >
        Powered by CF Server Monitor
      </a>
    </div>
  </footer>
</template>
