<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Legend,
  Filler
} from 'chart.js'
import { appState, getClients, initApp } from '../composables/useAppState.js'
import { clampApiIndex } from '../utils/config.js'
import { ALLOWED_HISTORY_HOURS } from '../utils/http.js'
import { MESSAGES } from '../utils/i18n.js'
import {
  formatBytes,
  formatMb,
  formatSpeed,
  formatUptime,
  getBocchiMood,
  getFlagPath,
  getOsIconPath,
  mergeServerSample,
  parseGpuInfo
} from '../utils/metrics.js'
import { getStickerUrl } from '../utils/stickers.js'
import { LiveSocketManager } from '../utils/ws.js'
import WsTimeoutBanner from '../components/WsTimeoutBanner.vue'

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend, Filler)

const props = defineProps({
  refreshNonce: { type: Number, default: 0 }
})

const route = useRoute()
const router = useRouter()
const t = computed(() => MESSAGES[appState.lang] || MESSAGES.zh)

const server = ref(null)
const historyRows = ref([])
const selectedHours = ref(0.167)
const loading = ref(false)
const loadError = ref('')
const historyAuthRequired = ref(false)
const wsStatus = ref('connecting')
const wsTimedOut = ref(false)

const cpuRamCanvas = ref(null)
const speedCanvas = ref(null)
const pingCanvas = ref(null)
const lossCanvas = ref(null)
const diskIoCanvas = ref(null)
const gpuCanvas = ref(null)

let charts = []
let wsManager = null

const HOUR_LABELS = {
  0.167: '10m',
  0.5: '30m',
  1: '1h',
  6: '6h',
  12: '12h',
  24: '24h',
  48: '48h',
  96: '96h',
  168: '7d'
}

const apiIndex = computed(() => clampApiIndex(route.query.apiIndex, getClients().length))
const currentClient = computed(() => getClients()[apiIndex.value] || getClients()[0])

const hasDiskIoHistory = computed(() =>
  historyRows.value.some((r) => r.disk && typeof r.disk === 'object')
)

const hasGpuHistory = computed(() =>
  historyRows.value.some((r) => parseGpuInfo(r.gpu_info).length > 0)
)

const gpuList = computed(() => parseGpuInfo(server.value?.gpu_info))
const mood = computed(() => (server.value ? getBocchiMood(server.value) : null))

function destroyCharts() {
  for (const ch of charts) {
    ch.destroy()
  }
  charts = []
}

function formatTsLabel(ts) {
  const d = new Date(Number(ts))
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  if (selectedHours.value >= 48) {
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`
  }
  return `${hh}:${mm}`
}

function makeLineChart(canvas, labels, datasets, yTitle = '') {
  if (!canvas || datasets.length === 0) return
  const textColor = appState.appearanceTheme === 'dark' ? '#d9bed0' : '#7a5a7a'
  const gridColor = appState.appearanceTheme === 'dark' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(122, 90, 122, 0.12)'
  const ch = new Chart(canvas, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { color: textColor, boxWidth: 12 } }
      },
      scales: {
        x: { ticks: { color: textColor, maxTicksLimit: 8 }, grid: { color: gridColor } },
        y: {
          ticks: { color: textColor },
          grid: { color: gridColor },
          title: yTitle ? { display: true, text: yTitle, color: textColor } : { display: false }
        }
      }
    }
  })
  charts.push(ch)
}

function renderCharts() {
  destroyCharts()
  const rows = historyRows.value
  if (rows.length === 0) return

  const labels = rows.map((r) => formatTsLabel(r.timestamp))
  const ramTotal = Number(server.value?.ram_total || 0)

  makeLineChart(cpuRamCanvas.value, labels, [
    {
      label: 'CPU %',
      data: rows.map((r) => r.cpu ?? null),
      borderColor: '#ec6a9c',
      backgroundColor: 'rgba(236, 106, 156, 0.15)',
      fill: true,
      tension: 0.25,
      pointRadius: 0
    },
    {
      label: 'RAM %',
      data: rows.map((r) => (ramTotal > 0 && r.ram_used != null ? Number(((r.ram_used / ramTotal) * 100).toFixed(1)) : null)),
      borderColor: '#6bb8f0',
      tension: 0.25,
      pointRadius: 0
    }
  ], '%')

  makeLineChart(speedCanvas.value, labels, [
    {
      label: 'Down (KB/s)',
      data: rows.map((r) => (r.net_in_speed != null ? Number((r.net_in_speed / 1024).toFixed(1)) : null)),
      borderColor: '#6bb8f0',
      tension: 0.25,
      pointRadius: 0
    },
    {
      label: 'Up (KB/s)',
      data: rows.map((r) => (r.net_out_speed != null ? Number((r.net_out_speed / 1024).toFixed(1)) : null)),
      borderColor: '#ec6a9c',
      tension: 0.25,
      pointRadius: 0
    }
  ], 'KB/s')

  const cfg = appState.config || {}
  const pingDefs = [
    { p: 'ping_ct', l: 'loss_ct', label: cfg.custom_ct_name || '电信', color: '#ec6a9c' },
    { p: 'ping_cu', l: 'loss_cu', label: cfg.custom_cu_name || '联通', color: '#f9d34a' },
    { p: 'ping_cm', l: 'loss_cm', label: cfg.custom_cm_name || '移动', color: '#6bb8f0' },
    { p: 'ping_bd', l: 'loss_bd', label: cfg.custom_bd_name || 'BGP', color: '#f25f6b' },
    { p: 'ping_node_1', l: 'loss_node_1', label: cfg.node_1_name || 'Node 1', color: '#a78bfa' },
    { p: 'ping_node_2', l: 'loss_node_2', label: cfg.node_2_name || 'Node 2', color: '#22c55e' },
    { p: 'ping_node_3', l: 'loss_node_3', label: cfg.node_3_name || 'Node 3', color: '#fb923c' },
    { p: 'ping_node_4', l: 'loss_node_4', label: cfg.node_4_name || 'Node 4', color: '#f472b6' }
  ]

  const pingDatasets = []
  const lossDatasets = []
  for (const def of pingDefs) {
    const hasConfiguredPing = rows.some((r) => r[def.p] !== false && r[def.p] !== undefined)
    if (hasConfiguredPing) {
      pingDatasets.push({
        label: def.label,
        data: rows.map((r) => (r[def.p] === false || r[def.p] === undefined ? null : r[def.p])),
        borderColor: def.color,
        tension: 0.2,
        pointRadius: 0,
        spanGaps: false
      })
    }
    const hasConfiguredLoss = rows.some((r) => r[def.l] !== false && r[def.l] !== undefined)
    if (hasConfiguredLoss) {
      lossDatasets.push({
        label: def.label,
        data: rows.map((r) => (r[def.l] === false || r[def.l] === undefined ? null : r[def.l])),
        borderColor: def.color,
        tension: 0.2,
        pointRadius: 0,
        spanGaps: false
      })
    }
  }
  makeLineChart(pingCanvas.value, labels, pingDatasets, 'ms')
  makeLineChart(lossCanvas.value, labels, lossDatasets, '%')

  if (hasDiskIoHistory.value) {
    makeLineChart(diskIoCanvas.value, labels, [
      {
        label: 'Read (KB/s)',
        data: rows.map((r) => (r.disk ? Number((r.disk.read_bps / 1024).toFixed(1)) : null)),
        borderColor: '#22c55e',
        tension: 0.25,
        pointRadius: 0
      },
      {
        label: 'Write (KB/s)',
        data: rows.map((r) => (r.disk ? Number((r.disk.write_bps / 1024).toFixed(1)) : null)),
        borderColor: '#fb923c',
        tension: 0.25,
        pointRadius: 0
      }
    ], 'KB/s')
  }

  if (hasGpuHistory.value) {
    makeLineChart(gpuCanvas.value, labels, [
      {
        label: 'GPU %',
        data: rows.map((r) => {
          const g = parseGpuInfo(r.gpu_info)
          return g[0]?.info ?? null
        }),
        borderColor: '#c084fc',
        tension: 0.25,
        pointRadius: 0
      }
    ], '%')
  }
}

async function loadHistoryOnly(hours) {
  selectedHours.value = hours
  const client = currentClient.value
  const id = String(route.params.id || '')
  if (!client || !id) return
  historyAuthRequired.value = false
  try {
    const rows = await client.fetchHistory(id, hours, { suppressAuthCallback: hours > 24 })
    historyRows.value = Array.isArray(rows) ? rows : []
    await nextTick()
    renderCharts()
  } catch (e) {
    if (e?.status === 401) {
      historyAuthRequired.value = true
      destroyCharts()
    } else if (e?.status !== 403) {
      loadError.value = e?.message || 'Failed to load history'
    }
  }
}

async function loadDetail(initWs = true) {
  const client = currentClient.value
  const id = String(route.params.id || '')
  if (!client || !id) return
  loading.value = true
  loadError.value = ''
  historyAuthRequired.value = false
  try {
    const [srvData, histData] = await Promise.all([
      client.fetchServer(id),
      client.fetchHistory(id, selectedHours.value, { suppressAuthCallback: selectedHours.value > 24 })
    ])
    let merged = { ...srvData }
    for (const upd of srvData?.latestReportUpdates || []) {
      if (upd?.serverId === id) {
        for (const s of upd.samples || []) {
          merged = mergeServerSample(merged, s)
        }
      }
    }
    server.value = merged
    historyRows.value = Array.isArray(histData) ? histData : []
    await nextTick()
    renderCharts()

    if (initWs) {
      if (wsManager) wsManager.destroy()
      wsManager = new LiveSocketManager({
        mode: 'single',
        targets: [{ baseUrl: client.baseUrl, serverId: id }],
        getJwt: () => client.getJwt(),
        timeoutMinutes: Number(appState.config?.frontend_ws_timeout_minutes || 0),
        onUpdates: (updates) => {
          for (const u of updates) {
            if (u.serverId === id && server.value) {
              let cur = server.value
              for (const s of u.samples || []) {
                cur = mergeServerSample(cur, s)
              }
              server.value = cur
            }
          }
        },
        onStatusChange: (st) => { wsStatus.value = st },
        onTimeout: () => { wsTimedOut.value = true },
        onVisibleRefresh: async () => { await loadDetail(false) }
      })
      wsManager.start()
    }
  } catch (e) {
    if (e?.status !== 401 && e?.status !== 403) {
      loadError.value = e?.message || 'Failed to load server detail'
    }
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await initApp()
  if (!appState.needsTurnstile && !appState.needsAuth) {
    await loadDetail(true)
  }
})

watch(
  () => [props.refreshNonce, route.params.id],
  async () => {
    if (!appState.needsTurnstile && !appState.needsAuth) {
      await loadDetail(true)
    }
  }
)

watch(
  () => appState.appearanceTheme,
  async () => {
    await nextTick()
    renderCharts()
  }
)

onBeforeUnmount(() => {
  wsManager?.destroy()
  destroyCharts()
})
</script>

<template>
  <div>
    <div class="detail-hero-bar glass">
      <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap">
        <button type="button" class="pill-btn" @click="router.push('/')">← {{ t.backToHome }}</button>
        <img v-if="mood" class="detail-sticker" :src="getStickerUrl(mood.id)" alt="" />
        <template v-if="server">
          <img class="flag-icon" :src="getFlagPath(server.region)" alt="" />
          <img class="os-icon" :src="getOsIconPath(server.os)" alt="" />
          <h2 style="margin: 0; font-size: 1.3rem; font-weight: 800">{{ server.name }}</h2>
          <span v-if="mood" class="mood-pill" :class="'mood-' + mood.id">
            {{ appState.lang === 'zh' ? mood.badgeZh : mood.badgeEn }}
          </span>
        </template>
      </div>

      <div style="display: flex; align-items: center; gap: 8px">
        <span class="ws-status-pill">
          <span class="ws-dot" :class="wsStatus"></span>
          <span>{{ wsStatus }}</span>
        </span>
        <a class="pill-btn" href="/admin#/admin">{{ t.adminEntry }}</a>
      </div>
    </div>

    <WsTimeoutBanner v-if="wsTimedOut" :t="t" @resume="wsTimedOut = false; wsManager?.continueAfterTimeout()" />

    <div v-if="loadError" class="timeout-banner glass">
      <span>{{ loadError }}</span>
    </div>

    <div v-if="server" class="detail-info-grid">
      <div class="info-tile glass">
        <div class="info-tile-label">{{ t.cpu }} ({{ server.cpu_cores || '?' }} Cores)</div>
        <div class="info-tile-val">{{ Number(server.cpu || 0).toFixed(1) }}% · {{ server.cpu_info || '--' }}</div>
      </div>
      <div class="info-tile glass">
        <div class="info-tile-label">{{ t.memory }} / {{ t.swap }}</div>
        <div class="info-tile-val">{{ formatMb(server.ram_used) }} / {{ formatMb(server.ram_total) }}</div>
      </div>
      <div class="info-tile glass">
        <div class="info-tile-label">{{ t.disk }}</div>
        <div class="info-tile-val">{{ formatMb(server.disk_used) }} / {{ formatMb(server.disk_total) }}</div>
      </div>
      <div class="info-tile glass">
        <div class="info-tile-label">{{ t.network }}</div>
        <div class="info-tile-val">
          <span class="speed-down">↓{{ formatSpeed(server.net_in_speed) }}</span>
          <span> / </span>
          <span class="speed-up">↑{{ formatSpeed(server.net_out_speed) }}</span>
        </div>
      </div>
      <div class="info-tile glass">
        <div class="info-tile-label">{{ t.monthlyTraffic }}</div>
        <div class="info-tile-val">↓{{ formatBytes(server.net_rx_monthly ?? server.net_rx) }} ↑{{ formatBytes(server.net_tx_monthly ?? server.net_tx) }}</div>
      </div>
      <div class="info-tile glass">
        <div class="info-tile-label">{{ t.uptime }} / {{ t.load }}</div>
        <div class="info-tile-val">{{ formatUptime(server.boot_time) }} · {{ server.load_avg || '--' }}</div>
      </div>
      <div class="info-tile glass">
        <div class="info-tile-label">{{ t.processes }}</div>
        <div class="info-tile-val">{{ server.processes ?? '--' }} / TCP {{ server.tcp_conn ?? '--' }} · UDP {{ server.udp_conn ?? '--' }}</div>
      </div>
      <div v-if="gpuList.length > 0" class="info-tile glass">
        <div class="info-tile-label">{{ t.gpu }}</div>
        <div class="info-tile-val">{{ gpuList[0].name }} ({{ gpuList[0].info ?? '--' }}%)</div>
      </div>
    </div>

    <div class="toolbar glass" style="margin-bottom: 14px">
      <strong>{{ t.historyTitle }}</strong>
      <div class="segmented">
        <button
          v-for="h in ALLOWED_HISTORY_HOURS"
          :key="h"
          type="button"
          class="chip-btn"
          :class="{ active: selectedHours === h }"
          @click="loadHistoryOnly(h)"
        >
          {{ HOUR_LABELS[h] }}
        </button>
      </div>
    </div>

    <div v-if="historyAuthRequired" class="dm-inline-notice" style="margin-bottom: 14px">
      <span>{{ t.historyAuthHint }}</span>
      <a class="primary-btn" style="height: 28px; padding: 0 12px; font-size: 0.76rem" href="/admin#/admin">
        {{ t.goAdminLogin }}
      </a>
    </div>

    <div class="charts-grid">
      <div class="chart-panel glass">
        <h3 class="chart-title">{{ t.loadNetChartTitle }}</h3>
        <div class="chart-box"><canvas ref="cpuRamCanvas"></canvas></div>
      </div>
      <div class="chart-panel glass">
        <h3 class="chart-title">{{ t.speedChartTitle }}</h3>
        <div class="chart-box"><canvas ref="speedCanvas"></canvas></div>
      </div>
      <div class="chart-panel glass">
        <h3 class="chart-title">{{ t.pingChartTitle }}</h3>
        <div class="chart-box"><canvas ref="pingCanvas"></canvas></div>
      </div>
      <div class="chart-panel glass">
        <h3 class="chart-title">{{ t.lossChartTitle }}</h3>
        <div class="chart-box"><canvas ref="lossCanvas"></canvas></div>
      </div>
      <div v-if="hasDiskIoHistory" class="chart-panel glass">
        <h3 class="chart-title">{{ t.diskIoChartTitle }}</h3>
        <div class="chart-box"><canvas ref="diskIoCanvas"></canvas></div>
      </div>
      <div v-if="hasGpuHistory" class="chart-panel glass">
        <h3 class="chart-title">{{ t.gpuChartTitle }}</h3>
        <div class="chart-box"><canvas ref="gpuCanvas"></canvas></div>
      </div>
    </div>
  </div>
</template>
