<script setup>
import { computed } from 'vue'
import { appState } from '../composables/useAppState.js'
import {
  formatBytes,
  formatMb,
  formatPing,
  formatPrice,
  formatSpeed,
  formatUptime,
  getBocchiMood,
  getFlagPath,
  getOsIconPath,
  isServerOnline,
  parseGpuInfo
} from '../utils/metrics.js'
import { gaugeDash, gaugeLevel } from '../utils/visual.js'
import { getStickerUrl } from '../utils/stickers.js'

const props = defineProps({
  server: { type: Object, required: true },
  sysConfig: { type: Object, default: () => ({}) },
  t: { type: Object, required: true }
})

const emit = defineEmits(['open'])

const GAUGE_R = 26

const online = computed(() => isServerOnline(props.server))
const mood = computed(() => getBocchiMood(props.server))
const wobbleActive = computed(() => Boolean(appState.themeOptions.enableWobble && mood.value.id === 'meltdown'))

const cpuPct = computed(() => Math.min(100, Math.max(0, Number(props.server.cpu || 0))))
const ramPct = computed(() => {
  const total = Number(props.server.ram_total || 0)
  return total > 0 ? Math.min(100, (Number(props.server.ram_used || 0) / total) * 100) : 0
})
const diskPct = computed(() => {
  const total = Number(props.server.disk_total || 0)
  return total > 0 ? Math.min(100, (Number(props.server.disk_used || 0) / total) * 100) : 0
})

const cpuDash = computed(() => gaugeDash(cpuPct.value, GAUGE_R))
const ramDash = computed(() => gaugeDash(ramPct.value, GAUGE_R))
const diskDash = computed(() => gaugeDash(diskPct.value, GAUGE_R))

const tagsList = computed(() =>
  String(props.server.tags || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4)
)

const priceInfo = computed(() => {
  if (props.sysConfig?.show_price === false) return null
  return formatPrice(props.server.price, props.server.currency, props.server.billing_cycle)
})

const gpuList = computed(() => parseGpuInfo(props.server.gpu_info))

const latencyChips = computed(() => {
  const cfg = appState.config || {}
  const defs = [
    { key: 'ping_ct', label: cfg.custom_ct_name || '电信', color: '#ec6a9c' },
    { key: 'ping_cu', label: cfg.custom_cu_name || '联通', color: '#f9d34a' },
    { key: 'ping_cm', label: cfg.custom_cm_name || '移动', color: '#6bb8f0' },
    { key: 'ping_bd', label: cfg.custom_bd_name || 'BGP', color: '#f25f6b' }
  ]
  return defs
    .map((d) => ({ ...d, formatted: formatPing(props.server[d.key]) }))
    .filter((d) => d.formatted !== null)
})

const showSparkline = computed(() =>
  props.sysConfig?.show_three_net_details === true &&
  Array.isArray(props.server.ping) &&
  props.server.ping.length > 0
)

const sparklineSeries = computed(() => {
  if (!showSparkline.value) return []
  const points = props.server.ping
  const keys = [
    { key: 'ct', color: '#ec6a9c' },
    { key: 'cu', color: '#f9d34a' },
    { key: 'cm', color: '#6bb8f0' },
    { key: 'bd', color: '#f25f6b' }
  ]
  const vals = []
  for (const p of points) {
    for (const k of keys) {
      if (typeof p[k.key] === 'number' && p[k.key] >= 0) vals.push(p[k.key])
    }
  }
  const maxV = Math.max(10, ...vals)
  const w = 260
  const h = 42
  return keys
    .map((k) => {
      const coords = points
        .map((p, idx) => {
          const v = p[k.key]
          if (typeof v !== 'number') return null
          const x = points.length === 1 ? w / 2 : (idx / (points.length - 1)) * w
          const y = h - 4 - (v / maxV) * (h - 8)
          return `${x.toFixed(1)},${y.toFixed(1)}`
        })
        .filter(Boolean)
      return { color: k.color, points: coords.join(' ') }
    })
    .filter((s) => s.points.includes(','))
})

function onFlagError(ev) {
  if (ev.target && !ev.target.dataset.fallback) {
    ev.target.dataset.fallback = '1'
    ev.target.src = '/flags/xx.svg'
  }
}

function onOsError(ev) {
  if (ev.target && !ev.target.dataset.fallback) {
    ev.target.dataset.fallback = '1'
    ev.target.src = '/os-icons/os-unknown.svg'
  }
}
</script>

<template>
  <article
    class="server-card glass"
    :class="{ offline: !online, wobble: wobbleActive }"
    @click="emit('open', server)"
  >
    <img class="mood-sticker" :src="getStickerUrl(mood.id)" alt="" />

    <div class="card-head">
      <div class="node-title-row">
        <img
          class="flag-icon"
          :src="getFlagPath(server.region)"
          :alt="server.region || 'region'"
          @error="onFlagError"
        />
        <img
          class="os-icon"
          :src="getOsIconPath(server.os)"
          :alt="server.os || 'OS'"
          @error="onOsError"
        />
        <span class="node-name">{{ server.name }}</span>
      </div>
      <span
        class="mood-pill"
        :class="'mood-' + mood.id"
        :title="appState.lang === 'zh' ? mood.quoteZh : mood.quoteEn"
      >
        {{ appState.lang === 'zh' ? mood.badgeZh : mood.badgeEn }}
      </span>
    </div>

    <div class="meta-tags">
      <span class="tag-badge">{{ server.server_group || 'Default' }}</span>
      <span v-if="server.arch" class="tag-badge">{{ server.arch }}</span>
      <span v-if="server.os" class="tag-badge">{{ server.os }}</span>
      <span v-for="tag in tagsList" :key="tag" class="tag-badge">#{{ tag }}</span>
    </div>

    <div class="gauges-row">
      <div class="gauge-item">
        <div class="gauge-svg-wrap">
          <svg class="gauge-svg" viewBox="0 0 64 64">
            <circle class="gauge-track" cx="32" cy="32" :r="GAUGE_R" />
            <circle
              class="gauge-arc"
              :class="gaugeLevel(cpuPct)"
              cx="32"
              cy="32"
              :r="GAUGE_R"
              :stroke-dasharray="cpuDash.dasharray"
              :stroke-dashoffset="cpuDash.dashoffset"
            />
          </svg>
          <span class="gauge-center">{{ cpuPct.toFixed(0) }}%</span>
        </div>
        <span class="gauge-label">{{ t.cpu }}</span>
        <span class="gauge-sub">{{ server.cpu_cores ? `${server.cpu_cores}C` : '--' }}</span>
      </div>

      <div class="gauge-item">
        <div class="gauge-svg-wrap">
          <svg class="gauge-svg" viewBox="0 0 64 64">
            <circle class="gauge-track" cx="32" cy="32" :r="GAUGE_R" />
            <circle
              class="gauge-arc"
              :class="gaugeLevel(ramPct)"
              cx="32"
              cy="32"
              :r="GAUGE_R"
              :stroke-dasharray="ramDash.dasharray"
              :stroke-dashoffset="ramDash.dashoffset"
            />
          </svg>
          <span class="gauge-center">{{ ramPct.toFixed(0) }}%</span>
        </div>
        <span class="gauge-label">{{ t.memory }}</span>
        <span class="gauge-sub">{{ formatMb(server.ram_used) }}/{{ formatMb(server.ram_total) }}</span>
      </div>

      <div class="gauge-item">
        <div class="gauge-svg-wrap">
          <svg class="gauge-svg" viewBox="0 0 64 64">
            <circle class="gauge-track" cx="32" cy="32" :r="GAUGE_R" />
            <circle
              class="gauge-arc"
              :class="gaugeLevel(diskPct)"
              cx="32"
              cy="32"
              :r="GAUGE_R"
              :stroke-dasharray="diskDash.dasharray"
              :stroke-dashoffset="diskDash.dashoffset"
            />
          </svg>
          <span class="gauge-center">{{ diskPct.toFixed(0) }}%</span>
        </div>
        <span class="gauge-label">{{ t.disk }}</span>
        <span class="gauge-sub">{{ formatMb(server.disk_used) }}/{{ formatMb(server.disk_total) }}</span>
      </div>
    </div>

    <div class="net-grid">
      <div>
        <div class="net-col-label">{{ t.network }}</div>
        <div class="net-col-val">
          <span class="speed-down">↓{{ formatSpeed(server.net_in_speed) }}</span>
          <span> / </span>
          <span class="speed-up">↑{{ formatSpeed(server.net_out_speed) }}</span>
        </div>
      </div>
      <div v-if="sysConfig?.show_tf !== false">
        <div class="net-col-label">{{ t.monthlyTraffic }}</div>
        <div class="net-col-val">
          ↓{{ formatBytes(server.net_rx_monthly ?? server.net_rx) }} / ↑{{ formatBytes(server.net_tx_monthly ?? server.net_tx) }}
        </div>
      </div>
    </div>

    <div v-if="latencyChips.length > 0" class="latency-chips">
      <span v-for="chip in latencyChips" :key="chip.key" class="lat-chip">
        <span class="lat-dot" :style="{ background: chip.color }"></span>
        <span>{{ chip.label }}:</span>
        <strong :style="{ color: chip.formatted.timeout ? '#e11d48' : 'inherit' }">{{ chip.formatted.text }}</strong>
      </span>
    </div>

    <svg v-if="showSparkline && sparklineSeries.length > 0" viewBox="0 0 260 42" style="width: 100%; height: 42px">
      <polyline
        v-for="(s, idx) in sparklineSeries"
        :key="idx"
        fill="none"
        :stroke="s.color"
        stroke-width="1.8"
        stroke-linecap="round"
        :points="s.points"
      />
    </svg>

    <div class="card-foot">
      <span class="num">{{ t.uptime }}: {{ formatUptime(server.boot_time) }}</span>
      <span v-if="gpuList.length > 0" class="num">GPU: {{ gpuList[0].info ?? '--' }}%</span>
      <span v-if="server.disk" class="num">IO: {{ formatSpeed(server.disk.read_bps) }}/{{ formatSpeed(server.disk.write_bps) }}</span>
      <span v-if="priceInfo">{{ priceInfo.free ? t.free : priceInfo.text }}</span>
      <span v-if="sysConfig?.show_expire !== false && server.expire_date">{{ t.expire }} {{ server.expire_date }}</span>
    </div>
  </article>
</template>
