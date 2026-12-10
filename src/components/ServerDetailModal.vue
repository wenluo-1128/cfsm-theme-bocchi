<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
import { appState, getClients } from '../composables/useAppState.js'
import { ALLOWED_HISTORY_HOURS } from '../utils/http.js'
import {
  buildProbeMatrix,
  computeExpireDaysLeft,
  computeTrafficQuota,
  formatBytes,
  formatMb,
  formatPrice,
  formatSpeed,
  formatUptime,
  getBocchiMood,
  getFlagPath,
  getOsIconPath,
  isServerOnline,
  loadLevel,
  mergeDetailAndLive,
  mergeServerSample,
  parseGpuInfo,
  parseLoadAvg
} from '../utils/metrics.js'
import { gaugeDash, gaugeLevel } from '../utils/visual.js'
import { getStickerUrl } from '../utils/stickers.js'

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend, Filler)

const props = defineProps({
  serverId: { type: String, required: true },
  apiIndex: { type: Number, default: 0 },
  liveServer: { type: Object, default: null },
  sysConfig: { type: Object, default: () => ({}) },
  wsStatus: { type: String, default: 'connecting' },
  t: { type: Object, required: true }
})

const emit = defineEmits(['close'])

const GAUGE_R = 28

const detailSnapshot = ref(null)
const historyRows = ref([])
const selectedHours = ref(0.167)
const loadingDetail = ref(false)
const loadingHistory = ref(false)
const detailError = ref('')
const historyAuthRequired = ref(false)
const historyError = ref('')
const nowTick = ref(Date.now())

const cpuRamCanvas = ref(null)
const speedCanvas = ref(null)
const pingCanvas = ref(null)
const lossCanvas = ref(null)
const diskIoCanvas = ref(null)
const gpuCanvas = ref(null)

let charts = []
let prevBodyOverflow = ''
let activeFetchSeq = 0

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

const currentClient = computed(() => getClients()[props.apiIndex] || getClients()[0])

const server = computed(() => mergeDetailAndLive(detailSnapshot.value, props.liveServer))

const online = computed(() => (server.value ? isServerOnline(server.value, nowTick.value) : false))
const mood = computed(() => (server.value ? getBocchiMood(server.value, nowTick.value) : null))

const cpuPct = computed(() => Math.min(100, Math.max(0, Number(server.value?.cpu || 0))))
const ramPct = computed(() => {
  const total = Number(server.value?.ram_total || 0)
  return total > 0 ? Math.min(100, (Number(server.value?.ram_used || 0) / total) * 100) : 0
})
const swapPct = computed(() => {
  const total = Number(server.value?.swap_total || 0)
  return total > 0 ? Math.min(100, (Number(server.value?.swap_used || 0) / total) * 100) : 0
})
const diskPct = computed(() => {
  const total = Number(server.value?.disk_total || 0)
  return total > 0 ? Math.min(100, (Number(server.value?.disk_used || 0) / total) * 100) : 0
})

const cpuDash = computed(() => gaugeDash(cpuPct.value, GAUGE_R))
const ramDash = computed(() => gaugeDash(ramPct.value, GAUGE_R))
const diskDash = computed(() => gaugeDash(diskPct.value, GAUGE_R))

const loadAvg = computed(() => parseLoadAvg(server.value?.load_avg))
const gpuList = computed(() => parseGpuInfo(server.value?.gpu_info))
const trafficQuota = computed(() => computeTrafficQuota(server.value || {}))
const expireInfo = computed(() => computeExpireDaysLeft(server.value?.expire_date, nowTick.value))
const priceInfo = computed(() =>
  server.value ? formatPrice(server.value.price, server.value.currency, server.value.billing_cycle) : null
)
const probeMatrix = computed(() => (server.value ? buildProbeMatrix(server.value, appState.config) : []))

const tagsList = computed(() =>
  String(server.value?.tags || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
)

const freshnessText = computed(() => {
  const ts = Number(server.value?.last_updated || 0)
  if (!ts) return '--'
  const diffSec = Math.max(0, Math.round((nowTick.value - ts) / 1000))
  if (diffSec <= 5) return props.t.justNow
  if (diffSec < 60) return `${diffSec}${props.t.secondsAgo}`
  const mins = Math.floor(diffSec / 60)
  return `${mins}${props.t.minutesAgo}`
})

const calcTypeLabel = computed(() => {
  const map = {
    total: props.t.calcTotal,
    dl: props.t.calcDl,
    ul: props.t.calcUl,
    max: props.t.calcMax
  }
  return map[trafficQuota.value.calcType] || props.t.calcTotal
})

const standaloneHref = computed(() => {
  const base = `#/server/${encodeURIComponent(props.serverId)}`
  return props.apiIndex > 0 ? `${base}?apiIndex=${props.apiIndex}` : base
})

const hasDiskIoHistory = computed(() =>
  historyRows.value.some((r) => r.disk && typeof r.disk === 'object')
)

const hasGpuHistory = computed(() =>
  historyRows.value.some((r) => parseGpuInfo(r.gpu_info).length > 0)
)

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
  const textColor = appState.appearanceTheme === 'dark' ? '#e7cbe0' : '#6d4c6d'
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
        legend: {
          labels: {
            color: textColor,
            boxWidth: 10,
            usePointStyle: true,
            pointStyle: 'circle',
            font: { size: 11 }
          }
        }
      },
      scales: {
        x: {
          ticks: { color: textColor, maxTicksLimit: 7, font: { size: 10 } },
          grid: { color: gridColor }
        },
        y: {
          ticks: { color: textColor, font: { size: 10 } },
          grid: { color: gridColor },
          title: yTitle ? { display: true, text: yTitle, color: textColor, font: { size: 10 } } : { display: false }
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
      data: rows.map((r) => (r.cpu != null ? Number(Number(r.cpu).toFixed(1)) : null)),
      borderColor: '#ec6a9c',
      backgroundColor: 'rgba(236, 106, 156, 0.16)',
      fill: true,
      borderWidth: 2,
      tension: 0.28,
      pointRadius: 0
    },
    {
      label: 'RAM %',
      data: rows.map((r) => (ramTotal > 0 && r.ram_used != null ? Number(((r.ram_used / ramTotal) * 100).toFixed(1)) : null)),
      borderColor: '#6bb8f0',
      backgroundColor: 'rgba(107, 184, 240, 0.10)',
      fill: true,
      borderWidth: 2,
      tension: 0.28,
      pointRadius: 0
    }
  ], '%')

  makeLineChart(speedCanvas.value, labels, [
    {
      label: 'Down (KB/s)',
      data: rows.map((r) => (r.net_in_speed != null ? Number((r.net_in_speed / 1024).toFixed(1)) : null)),
      borderColor: '#6bb8f0',
      backgroundColor: 'rgba(107, 184, 240, 0.14)',
      fill: true,
      borderWidth: 2,
      tension: 0.28,
      pointRadius: 0
    },
    {
      label: 'Up (KB/s)',
      data: rows.map((r) => (r.net_out_speed != null ? Number((r.net_out_speed / 1024).toFixed(1)) : null)),
      borderColor: '#ec6a9c',
      backgroundColor: 'rgba(236, 106, 156, 0.12)',
      fill: true,
      borderWidth: 2,
      tension: 0.28,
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
    if (rows.some((r) => r[def.p] !== false && r[def.p] !== undefined)) {
      pingDatasets.push({
        label: def.label,
        data: rows.map((r) => (r[def.p] === false || r[def.p] === undefined ? null : r[def.p])),
        borderColor: def.color,
        borderWidth: 1.8,
        tension: 0.22,
        pointRadius: 0,
        spanGaps: false
      })
    }
    if (rows.some((r) => r[def.l] !== false && r[def.l] !== undefined)) {
      lossDatasets.push({
        label: def.label,
        data: rows.map((r) => (r[def.l] === false || r[def.l] === undefined ? null : r[def.l])),
        borderColor: def.color,
        borderWidth: 1.8,
        tension: 0.22,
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
        borderWidth: 2,
        tension: 0.25,
        pointRadius: 0
      },
      {
        label: 'Write (KB/s)',
        data: rows.map((r) => (r.disk ? Number((r.disk.write_bps / 1024).toFixed(1)) : null)),
        borderColor: '#fb923c',
        borderWidth: 2,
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
        backgroundColor: 'rgba(192, 132, 252, 0.16)',
        fill: true,
        borderWidth: 2,
        tension: 0.25,
        pointRadius: 0
      }
    ], '%')
  }
}

async function loadInitialModalData() {
  const client = currentClient.value
  const id = props.serverId
  if (!client || !id) return

  const seq = ++activeFetchSeq
  loadingDetail.value = true
  detailError.value = ''
  historyAuthRequired.value = false
  historyError.value = ''

  try {
    const [srvData, histData] = await Promise.all([
      client.fetchServer(id),
      client.fetchHistory(id, selectedHours.value, { suppressAuthCallback: selectedHours.value > 24 })
    ])
    if (seq !== activeFetchSeq) return

    let merged = { ...srvData }
    for (const upd of srvData?.latestReportUpdates || []) {
      if (upd?.serverId === id) {
        for (const s of upd.samples || []) {
          merged = mergeServerSample(merged, s)
        }
      }
    }
    detailSnapshot.value = merged
    historyRows.value = Array.isArray(histData) ? histData : []
    await nextTick()
    renderCharts()
  } catch (e) {
    if (seq !== activeFetchSeq) return
    if (e?.status !== 401 && e?.status !== 403) {
      detailError.value = e?.message || 'Failed to load server detail'
    }
  } finally {
    if (seq === activeFetchSeq) {
      loadingDetail.value = false
    }
  }
}

async function switchHistoryRange(hours) {
  selectedHours.value = hours
  const client = currentClient.value
  const id = props.serverId
  if (!client || !id) return

  loadingHistory.value = true
  historyAuthRequired.value = false
  historyError.value = ''
  const seq = ++activeFetchSeq

  try {
    const rows = await client.fetchHistory(id, hours, { suppressAuthCallback: hours > 24 })
    if (seq !== activeFetchSeq) return
    historyRows.value = Array.isArray(rows) ? rows : []
    await nextTick()
    renderCharts()
  } catch (e) {
    if (seq !== activeFetchSeq) return
    if (e?.status === 401) {
      historyAuthRequired.value = true
      destroyCharts()
    } else if (e?.status !== 403) {
      historyError.value = e?.message || 'Failed to load history'
    }
  } finally {
    if (seq === activeFetchSeq) {
      loadingHistory.value = false
    }
  }
}

function onKeydown(ev) {
  if (ev.key === 'Escape') {
    emit('close')
  }
}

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

onMounted(() => {
  if (typeof document !== 'undefined') {
    prevBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeydown)
  }
  nowTick.value = Date.now()
  loadInitialModalData()
})

watch(
  () => props.liveServer?.last_updated,
  () => {
    nowTick.value = Date.now()
  }
)

watch(
  () => [props.serverId, props.apiIndex],
  () => {
    selectedHours.value = 0.167
    detailSnapshot.value = null
    historyRows.value = []
    destroyCharts()
    nowTick.value = Date.now()
    loadInitialModalData()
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
  if (typeof document !== 'undefined') {
    document.body.style.overflow = prevBodyOverflow
    window.removeEventListener('keydown', onKeydown)
  }
  destroyCharts()
})
</script>

<template>
  <Teleport to="body">
    <div
      class="detail-modal-backdrop"
      role="dialog"
      aria-modal="true"
      :aria-label="server?.name || 'Server Detail'"
      @click.self="emit('close')"
    >
      <section class="detail-modal-shell">
      <div class="dm-kessoku-bar" aria-hidden="true">
        <span style="background: var(--pink-500)"></span>
        <span style="background: var(--clip-yellow)"></span>
        <span style="background: var(--clip-blue)"></span>
        <span style="background: var(--kita-red)"></span>
      </div>

      <!-- Sticky Header Spotlight -->
      <header class="dm-header">
        <div class="dm-header-left">
          <div class="dm-sticker-badge">
            <img v-if="mood" :src="getStickerUrl(mood.id)" alt="" />
          </div>
          <div class="dm-title-block">
            <div class="dm-title-row">
              <img
                v-if="server"
                class="flag-icon"
                :src="getFlagPath(server.region)"
                :alt="server.region || 'region'"
                @error="onFlagError"
              />
              <img
                v-if="server"
                class="os-icon"
                :src="getOsIconPath(server.os)"
                :alt="server.os || 'OS'"
                @error="onOsError"
              />
              <h2 class="dm-title">{{ server?.name || '...' }}</h2>
              <span v-if="mood" class="mood-pill" :class="'mood-' + mood.id">
                {{ appState.lang === 'zh' ? mood.badgeZh : mood.badgeEn }}
              </span>
              <span class="ws-status-pill" style="height: 24px; padding: 0 9px; font-size: 0.7rem">
                <span class="ws-dot" :class="wsStatus"></span>
                <span class="num">{{ freshnessText }}</span>
              </span>
            </div>

            <p v-if="mood" class="dm-quote">
              「{{ appState.lang === 'zh' ? mood.quoteZh : mood.quoteEn }}」
            </p>

            <div v-if="server" class="dm-chips">
              <span class="tag-badge">{{ server.server_group || 'Default' }}</span>
              <span v-if="server.region && server.region !== server.server_group" class="tag-badge">{{ server.region }}</span>
              <span v-if="server.os" class="tag-badge">{{ server.os }}</span>
              <span v-if="server.arch" class="tag-badge">{{ server.arch }}</span>
              <span v-if="server.agent_version" class="tag-badge">Agent {{ server.agent_version }}</span>
              <span v-if="server.ip_v4 === '1' || server.ip_v4 === 1 || server.ip_v4 === true" class="tag-badge dm-ip-badge">IPv4 ✓</span>
              <span v-if="server.ip_v6 === '1' || server.ip_v6 === 1 || server.ip_v6 === true" class="tag-badge dm-ip-badge">IPv6 ✓</span>
              <span v-for="tag in tagsList" :key="tag" class="tag-badge">#{{ tag }}</span>
            </div>
          </div>
        </div>

        <div class="dm-header-actions">
          <div v-if="server" class="dm-uptime-pill">
            <span>{{ t.uptime }}</span>
            <strong class="num">{{ online ? formatUptime(server.boot_time, nowTick) : '--' }}</strong>
          </div>
          <a
            class="pill-btn"
            :href="standaloneHref"
            target="_blank"
            rel="noopener noreferrer"
            :title="t.openStandalone"
          >
            ↗ {{ t.openStandalone }}
          </a>
          <button
            type="button"
            class="dm-close-btn"
            :aria-label="t.close"
            :title="t.close + ' (Esc)'"
            @click="emit('close')"
          >
            ✕
          </button>
        </div>
      </header>

      <!-- Scrollable Modal Body -->
      <div class="dm-body">
        <div v-if="detailError" class="timeout-banner glass" style="margin-bottom: 12px">
          <span>{{ detailError }}</span>
        </div>

        <div v-if="loadingDetail && !server" class="dm-loading-state">
          <img :src="getStickerUrl('nervous')" alt="" style="width: 84px; height: 84px; object-fit: contain" />
          <span>{{ t.loadingDetail }}</span>
        </div>

        <template v-if="server">
          <!-- Zone A: Primary 4-Card Telemetry Bento -->
          <div class="dm-bento-grid">
            <!-- CPU + Load -->
            <div class="dm-card">
              <div class="dm-card-head">
                <span class="dm-card-title">{{ t.cpu }}</span>
                <span class="dm-card-badge num">{{ server.cpu_cores ? `${server.cpu_cores} Cores` : '--' }}</span>
              </div>
              <div class="dm-gauge-split">
                <div class="gauge-svg-wrap dm-gauge-lg">
                  <svg class="gauge-svg dm-gauge-lg" viewBox="0 0 68 68">
                    <circle class="gauge-track" cx="34" cy="34" :r="GAUGE_R" />
                    <circle
                      class="gauge-arc"
                      :class="gaugeLevel(cpuPct)"
                      cx="34"
                      cy="34"
                      :r="GAUGE_R"
                      :stroke-dasharray="cpuDash.dasharray"
                      :stroke-dashoffset="cpuDash.dashoffset"
                    />
                  </svg>
                  <span class="gauge-center num">{{ cpuPct.toFixed(1) }}%</span>
                </div>
                <div class="dm-card-meta">
                  <div class="dm-model-text" :title="server.cpu_info || ''">{{ server.cpu_info || '--' }}</div>
                  <div class="dm-sub-label">{{ t.load }} (1m / 5m / 15m)</div>
                  <div v-if="loadAvg" class="dm-load-pills num">
                    <span class="dm-load-pill" :class="'lvl-' + loadLevel(loadAvg.l1, server.cpu_cores)">{{ loadAvg.l1.toFixed(2) }}</span>
                    <span class="dm-load-pill" :class="'lvl-' + loadLevel(loadAvg.l5, server.cpu_cores)">{{ loadAvg.l5.toFixed(2) }}</span>
                    <span class="dm-load-pill" :class="'lvl-' + loadLevel(loadAvg.l15, server.cpu_cores)">{{ loadAvg.l15.toFixed(2) }}</span>
                  </div>
                  <div v-else class="num dm-muted-val">--</div>
                </div>
              </div>
            </div>

            <!-- Memory & Swap -->
            <div class="dm-card">
              <div class="dm-card-head">
                <span class="dm-card-title">{{ t.memory }} & {{ t.swap }}</span>
                <span class="dm-card-badge num">{{ formatMb(server.ram_total) }}</span>
              </div>
              <div class="dm-gauge-split">
                <div class="gauge-svg-wrap dm-gauge-lg">
                  <svg class="gauge-svg dm-gauge-lg" viewBox="0 0 68 68">
                    <circle class="gauge-track" cx="34" cy="34" :r="GAUGE_R" />
                    <circle
                      class="gauge-arc"
                      :class="gaugeLevel(ramPct)"
                      cx="34"
                      cy="34"
                      :r="GAUGE_R"
                      :stroke-dasharray="ramDash.dasharray"
                      :stroke-dashoffset="ramDash.dashoffset"
                    />
                  </svg>
                  <span class="gauge-center num">{{ ramPct.toFixed(0) }}%</span>
                </div>
                <div class="dm-card-meta">
                  <div class="dm-kv-row">
                    <span>RAM</span>
                    <strong class="num">{{ formatMb(server.ram_used) }} / {{ formatMb(server.ram_total) }}</strong>
                  </div>
                  <div class="dm-kv-row">
                    <span>{{ t.freeSpace }}</span>
                    <strong class="num">{{ formatMb(Math.max(0, Number(server.ram_total || 0) - Number(server.ram_used || 0))) }}</strong>
                  </div>
                  <div class="dm-swap-box">
                    <div class="dm-kv-row">
                      <span>{{ t.swap }}</span>
                      <strong class="num" v-if="Number(server.swap_total || 0) > 0">
                        {{ formatMb(server.swap_used) }} / {{ formatMb(server.swap_total) }}
                      </strong>
                      <span v-else class="dm-muted-val">{{ t.swapDisabled }}</span>
                    </div>
                    <div v-if="Number(server.swap_total || 0) > 0" class="dm-progress-track">
                      <div class="dm-progress-fill" :class="gaugeLevel(swapPct)" :style="{ width: swapPct + '%' }"></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Disk & Disk I/O -->
            <div class="dm-card">
              <div class="dm-card-head">
                <span class="dm-card-title">{{ t.disk }} & {{ t.diskIo }}</span>
                <span class="dm-card-badge num">{{ formatMb(server.disk_total) }}</span>
              </div>
              <div class="dm-gauge-split">
                <div class="gauge-svg-wrap dm-gauge-lg">
                  <svg class="gauge-svg dm-gauge-lg" viewBox="0 0 68 68">
                    <circle class="gauge-track" cx="34" cy="34" :r="GAUGE_R" />
                    <circle
                      class="gauge-arc"
                      :class="gaugeLevel(diskPct)"
                      cx="34"
                      cy="34"
                      :r="GAUGE_R"
                      :stroke-dasharray="diskDash.dasharray"
                      :stroke-dashoffset="diskDash.dashoffset"
                    />
                  </svg>
                  <span class="gauge-center num">{{ diskPct.toFixed(0) }}%</span>
                </div>
                <div class="dm-card-meta">
                  <div class="dm-kv-row">
                    <span>Used</span>
                    <strong class="num">{{ formatMb(server.disk_used) }} / {{ formatMb(server.disk_total) }}</strong>
                  </div>
                  <template v-if="server.disk">
                    <div class="dm-kv-row">
                      <span>{{ t.diskIoRead }} / {{ t.diskIoWrite }}</span>
                      <strong class="num">{{ formatSpeed(server.disk.read_bps) }} / {{ formatSpeed(server.disk.write_bps) }}</strong>
                    </div>
                    <div class="dm-io-pills num">
                      <span>{{ t.diskIoIops }}: {{ Number(server.disk.read_iops || 0).toFixed(1) }}/{{ Number(server.disk.write_iops || 0).toFixed(1) }}</span>
                      <span>{{ t.diskIoAwait }}: {{ Number(server.disk.await_ms || 0).toFixed(2) }}ms</span>
                      <span>{{ t.diskIoUtil }}: {{ Number(server.disk.util || 0).toFixed(1) }}%</span>
                    </div>
                  </template>
                  <div v-else class="dm-kv-row">
                    <span>{{ t.freeSpace }}</span>
                    <strong class="num">{{ formatMb(Math.max(0, Number(server.disk_total || 0) - Number(server.disk_used || 0))) }}</strong>
                  </div>
                </div>
              </div>
            </div>

            <!-- Network Speed & Traffic Quota -->
            <div class="dm-card">
              <div class="dm-card-head">
                <span class="dm-card-title">{{ t.network }} & {{ t.monthlyTraffic }}</span>
                <span v-if="trafficQuota.hasLimit" class="dm-card-badge num">{{ trafficQuota.percent.toFixed(1) }}%</span>
              </div>
              <div class="dm-net-hero">
                <div class="dm-net-speed-box">
                  <span class="dm-sub-label">↓ Down</span>
                  <strong class="speed-down num">{{ formatSpeed(server.net_in_speed) }}</strong>
                </div>
                <div class="dm-net-speed-box">
                  <span class="dm-sub-label">↑ Up</span>
                  <strong class="speed-up num">{{ formatSpeed(server.net_out_speed) }}</strong>
                </div>
              </div>
              <div class="dm-kv-row" style="margin-top: 6px">
                <span>{{ t.monthlyTraffic }}</span>
                <strong class="num">↓{{ formatBytes(server.net_rx_monthly ?? server.net_rx) }} · ↑{{ formatBytes(server.net_tx_monthly ?? server.net_tx) }}</strong>
              </div>
              <div class="dm-kv-row">
                <span>{{ t.totalTraffic }}</span>
                <strong class="num">↓{{ formatBytes(server.net_rx) }} · ↑{{ formatBytes(server.net_tx) }}</strong>
              </div>
              <div v-if="trafficQuota.hasLimit" class="dm-swap-box" style="margin-top: 6px">
                <div class="dm-kv-row">
                  <span>{{ t.trafficQuota }} ({{ calcTypeLabel }})</span>
                  <strong class="num">{{ formatBytes(trafficQuota.usedBytes) }} / {{ formatBytes(trafficQuota.limitBytes) }}</strong>
                </div>
                <div class="dm-progress-track">
                  <div class="dm-progress-fill" :class="gaugeLevel(trafficQuota.percent)" :style="{ width: trafficQuota.percent + '%' }"></div>
                </div>
              </div>
            </div>
          </div>

          <!-- Zone B: System Specs, Connections, Billing & GPU -->
          <div class="dm-specs-grid">
            <div class="dm-spec-tile">
              <div class="dm-spec-label">{{ t.processes }}</div>
              <div class="dm-spec-val num">
                {{ server.processes ?? '--' }} {{ t.procCount }}
              </div>
              <div class="dm-spec-sub num">
                {{ t.tcpConn }}: {{ server.tcp_conn ?? '--' }} · {{ t.udpConn }}: {{ server.udp_conn ?? '--' }}
              </div>
            </div>

            <div class="dm-spec-tile">
              <div class="dm-spec-label">{{ t.systemSpecs }}</div>
              <div class="dm-spec-val">{{ server.os || '--' }} ({{ server.arch || '--' }})</div>
              <div class="dm-spec-sub num">{{ t.kernel }}: {{ server.kernel_version || '--' }}</div>
            </div>

            <div class="dm-spec-tile">
              <div class="dm-spec-label">{{ t.networkStack }}</div>
              <div class="dm-spec-val num">
                Ping: {{ server.ping_mode || 'auto' }} · Mode: {{ server.connection_mode || 'auto' }}
              </div>
              <div class="dm-spec-sub num">
                {{ t.reportCycle }}: WSS {{ server.wss_report_interval || 2 }}s / HTTP {{ server.report_interval || 60 }}s · {{ t.resetDayLabel }} {{ trafficQuota.resetDay }}日
              </div>
            </div>

            <div class="dm-spec-tile">
              <div class="dm-spec-label">{{ t.billingTitle }}</div>
              <div class="dm-spec-val">
                <span>{{ priceInfo ? (priceInfo.free ? t.free : priceInfo.text) : t.notSet }}</span>
                <span v-if="server.expire_date" class="dm-expire-inline num"> · {{ server.expire_date }}</span>
              </div>
              <div class="dm-spec-sub">
                <span
                  v-if="expireInfo"
                  class="dm-expire-badge num"
                  :class="{ urgent: expireInfo.urgent, expired: expireInfo.expired }"
                >
                  {{ expireInfo.expired ? t.expired : `${t.daysLeft} ${expireInfo.days} ${t.daysUnit}` }}
                </span>
                <span v-else>{{ t.expire }}: {{ t.notSet }}</span>
                <span> · {{ t.autoRenewal }}: {{ server.auto_renewal === '1' || server.auto_renewal === 1 ? t.enabled : t.disabled }}</span>
              </div>
            </div>

            <div v-for="(gpu, idx) in gpuList" :key="idx" class="dm-spec-tile">
              <div class="dm-spec-label">{{ t.gpu }} #{{ idx + 1 }}</div>
              <div class="dm-spec-val">{{ gpu.name || 'GPU' }}</div>
              <div class="dm-spec-sub num">{{ gpu.info != null ? `${gpu.info}%` : '--' }}</div>
            </div>
          </div>

          <!-- Zone C: Live Kessoku 4-Color & Custom Nodes Probe Matrix -->
          <div v-if="probeMatrix.length > 0" class="dm-section-card">
            <div class="dm-section-head">
              <strong>{{ t.probeMatrixTitle }}</strong>
            </div>
            <div class="dm-probe-grid">
              <div v-for="probe in probeMatrix" :key="probe.key" class="dm-probe-card" :class="'tier-' + probe.tier">
                <div class="dm-probe-top">
                  <span class="dm-probe-name">
                    <span class="lat-dot" :style="{ background: probe.color }"></span>
                    {{ probe.label }}
                  </span>
                  <strong class="dm-probe-rtt num">{{ probe.ping ? probe.ping.text : '--' }}</strong>
                </div>
                <div class="dm-probe-bottom num">
                  <span>{{ t.packetLoss }}: {{ probe.loss ? probe.loss.text : '--' }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Zone D: History Charts -->
          <div class="dm-section-card">
            <div class="dm-section-head">
              <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
                <strong>{{ t.historyTitle }}</strong>
                <span v-if="historyRows.length > 0" class="tag-badge num">
                  {{ historyRows.length }} {{ t.samplesCount }}
                </span>
                <span v-if="loadingHistory" class="dm-muted-val" style="font-size: 0.78rem">Loading...</span>
              </div>
              <div class="segmented">
                <button
                  v-for="h in ALLOWED_HISTORY_HOURS"
                  :key="h"
                  type="button"
                  class="chip-btn"
                  :class="{ active: selectedHours === h }"
                  @click="switchHistoryRange(h)"
                >
                  {{ HOUR_LABELS[h] }}
                </button>
              </div>
            </div>

            <div v-if="historyAuthRequired" class="dm-inline-notice">
              <span>{{ t.historyAuthHint }}</span>
              <a class="primary-btn" style="height: 28px; padding: 0 12px; font-size: 0.76rem" href="/admin#/admin">
                {{ t.goAdminLogin }}
              </a>
            </div>
            <div v-else-if="historyError" class="dm-inline-notice">
              <span>{{ historyError }}</span>
            </div>
            <div v-else-if="!loadingDetail && !loadingHistory && historyRows.length === 0" class="dm-inline-notice">
              <span>{{ t.historyEmpty }}</span>
            </div>
            <div v-else class="dm-charts-grid">
              <div class="dm-chart-panel">
                <h4 class="chart-title">{{ t.loadNetChartTitle }}</h4>
                <div class="dm-chart-box"><canvas ref="cpuRamCanvas"></canvas></div>
              </div>
              <div class="dm-chart-panel">
                <h4 class="chart-title">{{ t.speedChartTitle }}</h4>
                <div class="dm-chart-box"><canvas ref="speedCanvas"></canvas></div>
              </div>
              <div class="dm-chart-panel">
                <h4 class="chart-title">{{ t.pingChartTitle }}</h4>
                <div class="dm-chart-box"><canvas ref="pingCanvas"></canvas></div>
              </div>
              <div class="dm-chart-panel">
                <h4 class="chart-title">{{ t.lossChartTitle }}</h4>
                <div class="dm-chart-box"><canvas ref="lossCanvas"></canvas></div>
              </div>
              <div v-if="hasDiskIoHistory" class="dm-chart-panel">
                <h4 class="chart-title">{{ t.diskIoChartTitle }}</h4>
                <div class="dm-chart-box"><canvas ref="diskIoCanvas"></canvas></div>
              </div>
              <div v-if="hasGpuHistory" class="dm-chart-panel">
                <h4 class="chart-title">{{ t.gpuChartTitle }}</h4>
                <div class="dm-chart-box"><canvas ref="gpuCanvas"></canvas></div>
              </div>
            </div>
          </div>
        </template>
      </div>
    </section>
  </div>
  </Teleport>
</template>
