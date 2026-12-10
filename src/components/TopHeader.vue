<script setup>
import { computed } from 'vue'
import { appState, applyDocumentTheme } from '../composables/useAppState.js'
import { formatBytes, formatSpeed } from '../utils/metrics.js'
import heroUrl from '../assets/bocchi-hero.webp'

const props = defineProps({
  stats: { type: Object, default: () => ({ total: 0, online: 0, offline: 0, globalSpeedIn: 0, globalSpeedOut: 0, globalNetRx: 0, globalNetTx: 0 }) },
  wsStatus: { type: String, default: 'connecting' },
  t: { type: Object, required: true }
})

const siteTitle = computed(() => appState.config?.site_title || 'CF Server Monitor')

const statusLabel = computed(() => {
  const map = {
    connected: props.t.liveConnected,
    connecting: props.t.liveConnecting,
    reconnecting: props.t.liveConnecting,
    paused: props.t.livePaused,
    disconnected: props.t.liveDisconnected,
    timeout: props.t.liveTimeout
  }
  return map[props.wsStatus] || props.t.liveConnecting
})

function toggleTheme() {
  applyDocumentTheme(appState.appearanceTheme === 'dark' ? 'light' : 'dark')
}

function toggleLang() {
  appState.lang = appState.lang === 'zh' ? 'en' : 'zh'
}
</script>

<template>
  <header class="hero glass">
    <div class="hero-petals" aria-hidden="true">
      <span class="petal petal-1"></span>
      <span class="petal petal-2"></span>
      <span class="petal petal-3"></span>
      <span class="petal petal-4"></span>
    </div>
    <div class="hero-halo" aria-hidden="true"></div>
    <img class="hero-art" :src="heroUrl" alt="" />

    <div class="hero-content">
      <div class="hero-top-actions">
        <span class="kessoku-badge">KESSOKU BAND · LIVE MONITOR</span>
        <span class="ws-status-pill">
          <span class="ws-dot" :class="wsStatus"></span>
          <span>{{ statusLabel }}</span>
        </span>
        <button type="button" class="pill-btn" @click="toggleTheme">
          {{ appState.appearanceTheme === 'dark' ? 'Starry' : 'Sakura' }}
        </button>
        <button type="button" class="pill-btn" @click="toggleLang">
          {{ appState.lang === 'zh' ? '中文' : 'EN' }}
        </button>
        <button type="button" class="pill-btn" @click="appState.settingsOpen = true">
          {{ t.themeSettings }}
        </button>
        <a class="pill-btn" href="/admin#/admin">{{ t.adminEntry }}</a>
      </div>

      <div class="hero-title-row">
        <h1 class="hero-title">{{ siteTitle }}</h1>
        <div class="hairclip-badge" aria-hidden="true">
          <span class="clip-cube clip-yellow"></span>
          <span class="clip-cube clip-blue"></span>
        </div>
      </div>

      <p class="hero-quote">{{ t.heroQuote }}</p>

      <div class="kpi-grid">
        <div class="kpi-pill">
          <div class="kpi-label">{{ t.totalServers }}</div>
          <div class="kpi-value num">{{ stats.total || 0 }}</div>
        </div>
        <div class="kpi-pill">
          <div class="kpi-label">{{ t.onlineServers }}</div>
          <div class="kpi-value num" style="color: #16a34a">{{ stats.online || 0 }}</div>
        </div>
        <div class="kpi-pill">
          <div class="kpi-label">{{ t.offlineServers }}</div>
          <div class="kpi-value num" style="color: #d97706">{{ stats.offline || 0 }}</div>
        </div>
        <div class="kpi-pill">
          <div class="kpi-label">{{ t.globalSpeed }}</div>
          <div class="kpi-value num" style="font-size: 0.84rem; line-height: 1.35">
            <div>↓{{ formatSpeed(stats.globalSpeedIn) }}</div>
            <div>↑{{ formatSpeed(stats.globalSpeedOut) }}</div>
          </div>
        </div>
        <div class="kpi-pill">
          <div class="kpi-label">{{ t.globalTraffic }}</div>
          <div class="kpi-value num" style="font-size: 0.84rem; line-height: 1.35">
            <div>↓{{ formatBytes(stats.globalNetRx) }}</div>
            <div>↑{{ formatBytes(stats.globalNetTx) }}</div>
          </div>
        </div>
      </div>
    </div>
  </header>
</template>
