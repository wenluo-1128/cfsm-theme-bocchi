<script setup>
import { appState } from '../composables/useAppState.js'
import {
  formatBytes,
  formatMb,
  formatPing,
  formatSpeed,
  getBocchiMood,
  getFlagPath,
  isServerOnline
} from '../utils/metrics.js'
import { gaugeLevel } from '../utils/visual.js'
import { getStickerUrl } from '../utils/stickers.js'

defineProps({
  servers: { type: Array, required: true },
  sysConfig: { type: Object, default: () => ({}) },
  t: { type: Object, required: true }
})

const emit = defineEmits(['open'])

function ramPct(s) {
  const total = Number(s.ram_total || 0)
  return total > 0 ? Math.min(100, (Number(s.ram_used || 0) / total) * 100) : 0
}

function diskPct(s) {
  const total = Number(s.disk_total || 0)
  return total > 0 ? Math.min(100, (Number(s.disk_used || 0) / total) * 100) : 0
}

function bestPing(s) {
  const p = formatPing(s.ping_ct) || formatPing(s.ping_cu) || formatPing(s.ping_cm) || formatPing(s.ping_bd)
  return p ? p.text : '--'
}

function onFlagError(ev) {
  if (ev.target && !ev.target.dataset.fallback) {
    ev.target.dataset.fallback = '1'
    ev.target.src = '/flags/xx.svg'
  }
}
</script>

<template>
  <div class="table-wrap glass">
    <table class="srv-table">
      <thead>
        <tr>
          <th>{{ t.colNode }}</th>
          <th>{{ t.colStatus }}</th>
          <th>{{ t.colCpu }}</th>
          <th>{{ t.colMem }}</th>
          <th>{{ t.colDisk }}</th>
          <th>{{ t.colNet }}</th>
          <th v-if="sysConfig?.show_tf !== false">{{ t.colTraffic }}</th>
          <th>{{ t.colLatency }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="s in servers" :key="s.id" @click="emit('open', s)">
          <td>
            <div style="display: flex; align-items: center; gap: 8px">
              <img :src="getStickerUrl(getBocchiMood(s).id)" alt="" style="width: 28px; height: 28px; object-fit: contain" />
              <img class="flag-icon" :src="getFlagPath(s.region)" :alt="s.region || ''" @error="onFlagError" />
              <strong>{{ s.name }}</strong>
              <span class="tag-badge">{{ s.server_group || 'Default' }}</span>
            </div>
          </td>
          <td>
            <span class="mood-pill" :class="'mood-' + getBocchiMood(s).id">
              {{ appState.lang === 'zh' ? getBocchiMood(s).badgeZh : getBocchiMood(s).badgeEn }}
            </span>
          </td>
          <td>
            <div class="mini-bar-wrap">
              <div class="mini-bar-track">
                <div class="mini-bar-fill" :class="gaugeLevel(Number(s.cpu || 0))" :style="{ width: Math.min(100, Number(s.cpu || 0)) + '%' }"></div>
              </div>
              <span>{{ Number(s.cpu || 0).toFixed(1) }}%</span>
            </div>
          </td>
          <td>
            <div class="mini-bar-wrap">
              <div class="mini-bar-track">
                <div class="mini-bar-fill" :class="gaugeLevel(ramPct(s))" :style="{ width: ramPct(s) + '%' }"></div>
              </div>
              <span>{{ ramPct(s).toFixed(0) }}% ({{ formatMb(s.ram_used) }})</span>
            </div>
          </td>
          <td>
            <div class="mini-bar-wrap">
              <div class="mini-bar-track">
                <div class="mini-bar-fill" :class="gaugeLevel(diskPct(s))" :style="{ width: diskPct(s) + '%' }"></div>
              </div>
              <span>{{ diskPct(s).toFixed(0) }}% ({{ formatMb(s.disk_used) }})</span>
            </div>
          </td>
          <td>
            <span class="speed-down">↓{{ formatSpeed(s.net_in_speed) }}</span>
            <span> / </span>
            <span class="speed-up">↑{{ formatSpeed(s.net_out_speed) }}</span>
          </td>
          <td v-if="sysConfig?.show_tf !== false">↓{{ formatBytes(s.net_rx_monthly ?? s.net_rx) }} ↑{{ formatBytes(s.net_tx_monthly ?? s.net_tx) }}</td>
          <td>{{ isServerOnline(s) ? bestPing(s) : '--' }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
