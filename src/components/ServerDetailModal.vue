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
  buildModalLatencyCapsules,
  computeExpireDaysLeft,
  computeTrafficQuota,
  formatBytes,
  formatMb,
  formatPrice,
  formatRegionLabel,
  formatSpeed,
  formatUptime,
  getBocchiMood,
  getFlagPath,
  getOsIconPath,
  isServerOnline,
  mergeDetailAndLive,
  mergeServerSample,
  parseGpuInfo,
  parseLoadAvg,
  resolveLatencyHours
} from '../utils/metrics.js'
import { gaugeLevel } from '../utils/visual.js'
import { getModalSceneUrl } from '../utils/stickers.js'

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

const detailSnapshot = ref(null)
const historyRows = ref([])
const latencyHistoryRows = ref([])
const selectedHours = ref(0.167)
const loadingDetail = ref(false)
const loadingHistory = ref(false)
const detailError = ref('')
const historyAuthRequired = ref(false)
const historyError = ref('')
const nowTick = ref(Date.now())

const pingCanvas = ref(null)
const cpuLoadCanvas = ref(null)
const ramCanvas = ref(null)
const diskCanvas = ref(null)
const netCanvas = ref(null)
const diskIoCanvas = ref(null)
const gpuCanvas = ref(null)

let charts = []
let prevBodyOverflow = ''
let activeFetchSeq = 0
let oneHourCache = null

const HOUR_LABELS_ZH = {
  0.167: '实时',
  0.5: '30分',
  1: '1小时',
  6: '6小时',
  12: '12小时',
  24: '24小时',
  48: '48小时',
  96: '96小时',
  168: '7天'
}

const HOUR_LABELS_EN = {
  0.167: 'Live',
  0.5: '30m',
  1: '1h',
  6: '6h',
  12: '12h',
  24: '24h',
  48: '48h',
  96: '96h',
  168: '7d'
}

const hourLabels = computed(() => (appState.lang === 'zh' ? HOUR_LABELS_ZH : HOUR_LABELS_EN))
const currentClient = computed(() => getClients()[props.apiIndex] || getClients()[0])
const server = computed(() => mergeDetailAndLive(detailSnapshot.value, props.liveServer))

const online = computed(() => (server.value ? isServerOnline(server.value, nowTick.value) : false))
const mood = computed(() => (server.value ? getBocchiMood(server.value, nowTick.value) : null))

const sceneStampText = computed(() => {
  const id = mood.value?.id
  if (id === 'mango-box') return props.t.sceneStampMango
  if (id === 'meltdown') return props.t.sceneStampMeltdown
  if (id === 'nervous') return props.t.sceneStampNervous
  return props.t.sceneStampShredding
})

const cpuPct = computed(() => Math.min(100, Math.max(0, Number(server.value?.cpu || 0))))
const loadAvg = computed(() => parseLoadAvg(server.value?.load_avg))
const gpuList = computed(() => parseGpuInfo(server.value?.gpu_info))
const trafficQuota = computed(() => computeTrafficQuota(server.value || {}))
const expireInfo = computed(() => computeExpireDaysLeft(server.value?.expire_date, nowTick.value))
const priceInfo = computed(() =>
  server.value ? formatPrice(server.value.price, server.value.currency, server.value.billing_cycle) : null
)

const effectiveLatencyHours = computed(() => resolveLatencyHours(selectedHours.value))
const latencyCapsules = computed(() =>
  server.value ? buildModalLatencyCapsules(latencyHistoryRows.value, server.value, appState.config, 40) : []
)

const hasDiskIoHistory = computed(() =>
  historyRows.value.some((r) => r.disk && typeof r.disk === 'object')
)

const hasGpuHistory = computed(() =>
  historyRows.value.some((r) => parseGpuInfo(r.gpu_info).length > 0)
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

const reportedClockText = computed(() => {
  const ts = Number(server.value?.last_updated || 0)
  if (!ts) return '--:--:--'
  const d = new Date(ts)
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
})

const standaloneHref = computed(() => {
  const base = `#/server/${encodeURIComponent(props.serverId)}`
  return props.apiIndex > 0 ? `${base}?apiIndex=${props.apiIndex}` : base
})

function destroyCharts() {
  for (const ch of charts) {
    ch.destroy()
  }
  charts = []
}

function formatTsLabel(ts, hours = selectedHours.value) {
  const d = new Date(Number(ts))
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  if (hours >= 48) {
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`
  }
  return `${hh}:${mm}`
}

function makeLineChart(canvas, labels, datasets, { yTitle = '', ySuggestedMax = null, dualY = false, y2Title = '' } = {}) {
  if (!canvas || datasets.length === 0) return
  const isDark = appState.appearanceTheme === 'dark'
  const textColor = isDark ? '#e7cbe0' : '#6d4c6d'
  const gridColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(74, 44, 74, 0.10)'

  const scales = {
    x: {
      ticks: { color: textColor, maxTicksLimit: 5, font: { size: 10 } },
      grid: { color: gridColor }
    },
    y: {
      position: 'left',
      ticks: { color: textColor, font: { size: 10 }, maxTicksLimit: 5 },
      grid: { color: gridColor },
      suggestedMin: 0,
      ...(ySuggestedMax != null ? { suggestedMax: ySuggestedMax } : {}),
      title: yTitle ? { display: false, text: yTitle } : { display: false }
    }
  }

  if (dualY) {
    scales.yLoad = {
      position: 'right',
      ticks: { color: '#6bb8f0', font: { size: 10 }, maxTicksLimit: 5 },
      grid: { drawOnChartArea: false },
      suggestedMin: 0,
      title: y2Title ? { display: false, text: y2Title } : { display: false }
    }
  }

  const ch = new Chart(canvas, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false }
      },
      scales
    }
  })
  charts.push(ch)
}

function renderCharts() {
  destroyCharts()
  const rows = historyRows.value
  const latRows = latencyHistoryRows.value
  if (rows.length === 0 && latRows.length === 0) return

  // 1. Latency Curve (clamped to >=1h window for sub-hour selections)
  if (latRows.length > 0) {
    const latLabels = latRows.map((r) => formatTsLabel(r.timestamp, effectiveLatencyHours.value))
    const cfg = appState.config || {}
    const pingDefs = [
      { p: 'ping_ct', label: cfg.custom_ct_name || '电信', color: '#6bb8f0' },
      { p: 'ping_cu', label: cfg.custom_cu_name || '联通', color: '#ec6a9c' },
      { p: 'ping_cm', label: cfg.custom_cm_name || '移动', color: '#22c55e' },
      { p: 'ping_bd', label: cfg.custom_bd_name || 'BGP', color: '#f9d34a' },
      { p: 'ping_node_1', label: cfg.node_1_name || 'Node 1', color: '#a78bfa' },
      { p: 'ping_node_2', label: cfg.node_2_name || 'Node 2', color: '#fb923c' },
      { p: 'ping_node_3', label: cfg.node_3_name || 'Node 3', color: '#f472b6' },
      { p: 'ping_node_4', label: cfg.node_4_name || 'Node 4', color: '#14b8a6' }
    ]
    const pingDatasets = []
    for (const def of pingDefs) {
      if (latRows.some((r) => r[def.p] !== false && r[def.p] !== undefined)) {
        pingDatasets.push({
          label: def.label,
          data: latRows.map((r) => (r[def.p] === false || r[def.p] === undefined ? null : r[def.p])),
          borderColor: def.color,
          backgroundColor: `${def.color}22`,
          fill: true,
          borderWidth: 1.8,
          tension: 0.25,
          pointRadius: 0,
          spanGaps: false
        })
      }
    }
    makeLineChart(pingCanvas.value, latLabels, pingDatasets, { yTitle: 'ms' })
  }

  if (rows.length === 0) return
  const labels = rows.map((r) => formatTsLabel(r.timestamp, selectedHours.value))

  // 2. CPU % & Load 1m
  makeLineChart(
    cpuLoadCanvas.value,
    labels,
    [
      {
        label: 'CPU %',
        yAxisID: 'y',
        data: rows.map((r) => (r.cpu != null ? Number(Number(r.cpu).toFixed(1)) : null)),
        borderColor: '#6bb8f0',
        backgroundColor: 'rgba(107, 184, 240, 0.18)',
        fill: true,
        borderWidth: 2,
        tension: 0.28,
        pointRadius: 0
      },
      {
        label: 'Load',
        yAxisID: 'yLoad',
        data: rows.map((r) => parseLoadAvg(r.load_avg)?.l1 ?? null),
        borderColor: '#a78bfa',
        backgroundColor: 'rgba(167, 139, 250, 0.14)',
        fill: true,
        borderWidth: 1.8,
        tension: 0.28,
        pointRadius: 0
      }
    ],
    { yTitle: '%', ySuggestedMax: 100, dualY: true, y2Title: 'Load' }
  )

  // 3. RAM
  const ramMaxMb = Number(server.value?.ram_total || 0) || null
  makeLineChart(
    ramCanvas.value,
    labels,
    [
      {
        label: 'RAM (MB)',
        data: rows.map((r) => (r.ram_used != null ? Math.round(Number(r.ram_used)) : null)),
        borderColor: '#ec6a9c',
        backgroundColor: 'rgba(236, 106, 156, 0.22)',
        fill: true,
        borderWidth: 2,
        tension: 0.28,
        pointRadius: 0
      }
    ],
    { yTitle: 'MB', ySuggestedMax: ramMaxMb }
  )

  // 4. Disk
  const diskMaxGb = Number(server.value?.disk_total || 0) > 0 ? Number((Number(server.value.disk_total) / 1024).toFixed(1)) : null
  makeLineChart(
    diskCanvas.value,
    labels,
    [
      {
        label: 'Disk (GB)',
        data: rows.map((r) => (r.disk_used != null ? Number((Number(r.disk_used) / 1024).toFixed(2)) : null)),
        borderColor: '#22c55e',
        backgroundColor: 'rgba(34, 197, 94, 0.20)',
        fill: true,
        borderWidth: 2,
        tension: 0.28,
        pointRadius: 0
      }
    ],
    { yTitle: 'GB', ySuggestedMax: diskMaxGb }
  )

  // 5. Network Speed
  makeLineChart(
    netCanvas.value,
    labels,
    [
      {
        label: 'Up (KB/s)',
        data: rows.map((r) => (r.net_out_speed != null ? Number((r.net_out_speed / 1024).toFixed(1)) : null)),
        borderColor: '#ec6a9c',
        backgroundColor: 'rgba(236, 106, 156, 0.16)',
        fill: true,
        borderWidth: 2,
        tension: 0.28,
        pointRadius: 0
      },
      {
        label: 'Down (KB/s)',
        data: rows.map((r) => (r.net_in_speed != null ? Number((r.net_in_speed / 1024).toFixed(1)) : null)),
        borderColor: '#22c55e',
        backgroundColor: 'rgba(34, 197, 94, 0.18)',
        fill: true,
        borderWidth: 2,
        tension: 0.28,
        pointRadius: 0
      }
    ],
    { yTitle: 'KB/s' }
  )

  // 6. Optional Disk I/O
  if (hasDiskIoHistory.value) {
    makeLineChart(diskIoCanvas.value, labels, [
      {
        label: 'Read (KB/s)',
        data: rows.map((r) => (r.disk ? Number((r.disk.read_bps / 1024).toFixed(1)) : null)),
        borderColor: '#22c55e',
        backgroundColor: 'rgba(34, 197, 94, 0.14)',
        fill: true,
        borderWidth: 2,
        tension: 0.25,
        pointRadius: 0
      },
      {
        label: 'Write (KB/s)',
        data: rows.map((r) => (r.disk ? Number((r.disk.write_bps / 1024).toFixed(1)) : null)),
        borderColor: '#fb923c',
        backgroundColor: 'rgba(251, 146, 60, 0.14)',
        fill: true,
        borderWidth: 2,
        tension: 0.25,
        pointRadius: 0
      }
    ])
  }

  // 7. Optional GPU
  if (hasGpuHistory.value) {
    makeLineChart(
      gpuCanvas.value,
      labels,
      [
        {
          label: 'GPU %',
          data: rows.map((r) => {
            const g = parseGpuInfo(r.gpu_info)
            return g[0]?.info ?? null
          }),
          borderColor: '#c084fc',
          backgroundColor: 'rgba(192, 132, 252, 0.18)',
          fill: true,
          borderWidth: 2,
          tension: 0.25,
          pointRadius: 0
        }
      ],
      { ySuggestedMax: 100 }
    )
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
    const hours = selectedHours.value
    const latHours = resolveLatencyHours(hours)
    const needSeparateLat = latHours !== hours

    const [srvData, histData, latData] = await Promise.all([
      client.fetchServer(id),
      client.fetchHistory(id, hours, { suppressAuthCallback: hours > 24 }),
      needSeparateLat
        ? client.fetchHistory(id, latHours, { suppressAuthCallback: latHours > 24 })
        : Promise.resolve(null)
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
    const histArr = Array.isArray(histData) ? histData : []
    const latArr = needSeparateLat ? (Array.isArray(latData) ? latData : []) : histArr
    if (latHours === 1) {
      oneHourCache = latArr
    }
    historyRows.value = histArr
    latencyHistoryRows.value = latArr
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

  const latHours = resolveLatencyHours(hours)

  // Reuse cached 1h payload directly when switching to 1h
  if (hours === 1 && oneHourCache) {
    historyAuthRequired.value = false
    historyError.value = ''
    historyRows.value = oneHourCache
    latencyHistoryRows.value = oneHourCache
    await nextTick()
    renderCharts()
    return
  }

  loadingHistory.value = true
  historyAuthRequired.value = false
  historyError.value = ''
  const seq = ++activeFetchSeq

  try {
    const needSeparateLat = latHours !== hours && !(latHours === 1 && oneHourCache)
    const [rows, latRows] = await Promise.all([
      client.fetchHistory(id, hours, { suppressAuthCallback: hours > 24 }),
      needSeparateLat
        ? client.fetchHistory(id, latHours, { suppressAuthCallback: latHours > 24 })
        : Promise.resolve(null)
    ])
    if (seq !== activeFetchSeq) return

    const histArr = Array.isArray(rows) ? rows : []
    let latArr
    if (latHours === hours) {
      latArr = histArr
    } else if (latHours === 1 && oneHourCache) {
      latArr = oneHourCache
    } else {
      latArr = Array.isArray(latRows) ? latRows : []
    }
    if (latHours === 1) {
      oneHourCache = latArr
    }

    historyRows.value = histArr
    latencyHistoryRows.value = latArr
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
    oneHourCache = null
    detailSnapshot.value = null
    historyRows.value = []
    latencyHistoryRows.value = []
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
      <section class="dm-comic-shell detail-modal-shell">
        <!-- Top Anime Window Banner (Image 2 Style × Bocchi Pink) -->
        <header class="dm-comic-titlebar">
          <div class="dm-comic-tb-left">
            <img
              v-if="server"
              class="dm-comic-flag"
              :src="getFlagPath(server.region)"
              :alt="server.region || 'region'"
              @error="onFlagError"
            />
            <div style="min-width: 0">
              <div class="dm-comic-subtitle">{{ t.logSubtitle }}</div>
              <div class="dm-comic-title-row">
                <h2 class="dm-comic-title">{{ server?.name || '...' }}</h2>
                <span class="hairclip-badge" style="padding: 3px 5px; background: rgba(255,255,255,0.22); border-color: rgba(255,255,255,0.45)" aria-hidden="true">
                  <span class="clip-cube clip-yellow" style="width: 8px; height: 8px"></span>
                  <span class="clip-cube clip-blue" style="width: 8px; height: 8px"></span>
                </span>
              </div>
            </div>
          </div>

          <div class="dm-comic-tb-right">
            <span class="dm-comic-status-pill" :class="{ offline: !online }">
              {{ online ? t.statusOnline : t.statusOffline }}
            </span>
            <a
              class="dm-comic-icon-btn dm-comic-standalone"
              :href="standaloneHref"
              target="_blank"
              rel="noopener noreferrer"
              :title="t.openStandalone"
            >
              ↗ <span class="dm-standalone-text">{{ t.openStandalone }}</span>
            </a>
            <button
              type="button"
              class="dm-comic-icon-btn dm-comic-close"
              :aria-label="t.close"
              :title="t.close + ' (Esc)'"
              @click="emit('close')"
            >
              ✕
            </button>
          </div>
        </header>

        <!-- 2-Column Body -->
        <div class="dm-comic-body">
          <!-- Left Comic Sidebar -->
          <aside class="dm-comic-sidebar">
            <div class="dm-scene-box">
              <img v-if="mood" :src="getModalSceneUrl(mood.id)" alt="" />
              <span class="dm-scene-stamp">{{ sceneStampText }}</span>
            </div>

            <div v-if="server" class="dm-speech-bubble">
              {{ server.name }}{{ online ? t.modalBubbleSuffix : t.modalBubbleOfflineSuffix }}
            </div>

            <div v-if="server" class="dm-spec-sheet">
              <div class="dm-spec-row">
                <span class="dm-spec-k">CPU</span>
                <span class="dm-spec-v">{{ server.cpu_info || '--' }} · {{ server.cpu_cores || '?' }} {{ t.coresUnit }}</span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.arch }}</span>
                <span class="dm-spec-v num">{{ server.arch || '--' }}</span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">OS</span>
                <span class="dm-spec-v">{{ server.os || '--' }}</span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.kernel }}</span>
                <span class="dm-spec-v num">{{ server.kernel_version || '--' }}</span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.locationLabel }}</span>
                <span class="dm-spec-v" style="display: inline-flex; align-items: center; gap: 5px">
                  <img class="flag-icon" :src="getFlagPath(server.region)" alt="" @error="onFlagError" />
                  <span>{{ formatRegionLabel(server.region, appState.lang) }}</span>
                </span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.ramLabel }}</span>
                <span class="dm-spec-v num">{{ formatMb(server.ram_used) }} / {{ formatMb(server.ram_total) }}</span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.swap }}</span>
                <span class="dm-spec-v num">
                  {{ Number(server.swap_total || 0) > 0 ? `${formatMb(server.swap_used)} / ${formatMb(server.swap_total)}` : t.noneLabel }}
                </span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.diskLabel }}</span>
                <span class="dm-spec-v num">{{ formatMb(server.disk_used) }} / {{ formatMb(server.disk_total) }}</span>
              </div>
              <div v-if="server.disk" class="dm-spec-row">
                <span class="dm-spec-k">{{ t.diskIo }}</span>
                <span class="dm-spec-v num">
                  R {{ formatSpeed(server.disk.read_bps) }} · W {{ formatSpeed(server.disk.write_bps) }}
                </span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.liveSpeedLabel }}</span>
                <span class="dm-spec-v num">
                  <span class="speed-up">↑{{ formatSpeed(server.net_out_speed) }}</span>
                  <span> · </span>
                  <span class="speed-down">↓{{ formatSpeed(server.net_in_speed) }}</span>
                </span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.monthlyLabel }}</span>
                <span class="dm-spec-v num">↑{{ formatBytes(server.net_tx_monthly ?? server.net_tx) }} · ↓{{ formatBytes(server.net_rx_monthly ?? server.net_rx) }}</span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.cumulativeLabel }}</span>
                <span class="dm-spec-v num">↑{{ formatBytes(server.net_tx) }} · ↓{{ formatBytes(server.net_rx) }}</span>
              </div>
              <div v-if="trafficQuota.hasLimit" class="dm-spec-row">
                <span class="dm-spec-k">{{ t.trafficQuota }}</span>
                <div class="dm-spec-v">
                  <div class="num">{{ formatBytes(trafficQuota.usedBytes) }} / {{ formatBytes(trafficQuota.limitBytes) }} ({{ trafficQuota.percent.toFixed(0) }}%)</div>
                  <div class="dm-progress-track" style="margin-top: 3px">
                    <div class="dm-progress-fill" :class="gaugeLevel(trafficQuota.percent)" :style="{ width: trafficQuota.percent + '%' }"></div>
                  </div>
                </div>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.loadShort }}</span>
                <span class="dm-spec-v num">{{ server.load_avg || '--' }}</span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.connections }}</span>
                <span class="dm-spec-v num">TCP {{ server.tcp_conn ?? '--' }} · UDP {{ server.udp_conn ?? '--' }} · {{ t.procCount }} {{ server.processes ?? '--' }}</span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.uptimeShort }}</span>
                <span class="dm-spec-v num">{{ online ? formatUptime(server.boot_time, nowTick) : '--' }}</span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.expire }}</span>
                <span class="dm-spec-v num">
                  <span>{{ server.expire_date || t.notSet }}</span>
                  <span v-if="expireInfo" class="dm-expire-badge" :class="{ urgent: expireInfo.urgent, expired: expireInfo.expired }" style="margin-left: 5px">
                    {{ expireInfo.expired ? t.expired : `${t.daysLeft} ${expireInfo.days} ${t.daysUnit}` }}
                  </span>
                </span>
              </div>
              <div v-if="priceInfo" class="dm-spec-row">
                <span class="dm-spec-k">{{ t.billingTitle }}</span>
                <span class="dm-spec-v num">{{ priceInfo.free ? t.free : priceInfo.text }}</span>
              </div>
              <div v-if="gpuList.length > 0" class="dm-spec-row">
                <span class="dm-spec-k">{{ t.gpu }}</span>
                <span class="dm-spec-v num">{{ gpuList[0].name }} ({{ gpuList[0].info ?? '--' }}%)</span>
              </div>
              <div class="dm-spec-row">
                <span class="dm-spec-k">{{ t.reportedShort }}</span>
                <span class="dm-spec-v num">{{ freshnessText }} · {{ server.agent_version || '' }}</span>
              </div>
            </div>
          </aside>

          <!-- Right Main Telemetry Grid -->
          <main class="dm-comic-main">
            <div class="dm-comic-topbar">
              <div class="dm-comic-tabs">
                <button
                  v-for="h in ALLOWED_HISTORY_HOURS"
                  :key="h"
                  type="button"
                  class="dm-comic-tab"
                  :class="{ active: selectedHours === h }"
                  @click="switchHistoryRange(h)"
                >
                  {{ hourLabels[h] }}
                </button>
              </div>
              <span class="dm-comic-reported num">
                {{ loadingHistory ? 'Loading...' : `${t.reportedAt} ${reportedClockText}` }}
              </span>
            </div>

            <div v-if="detailError" class="dm-inline-notice">
              <span>{{ detailError }}</span>
            </div>

            <div v-if="loadingDetail && !server" class="dm-loading-state">
              <span>{{ t.loadingDetail }}</span>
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

            <div v-else-if="server" class="dm-comic-grid">
              <!-- Card 1: 40-Capsule Latency Monitor (Image 2 Top-Left) -->
              <div v-if="latencyCapsules.length > 0" class="dm-comic-panel">
                <div class="dm-comic-panel-head">
                  <span class="dm-comic-panel-title">{{ t.latencyMonitorTitle }}</span>
                  <span class="dm-comic-reported num">{{ t.recentWindowLabel }} {{ hourLabels[effectiveLatencyHours] }}</span>
                </div>
                <div class="dm-capsule-list">
                  <div v-for="c in latencyCapsules" :key="c.key" class="dm-capsule-item">
                    <div class="dm-capsule-meta">
                      <span class="dm-capsule-name">
                        <span class="lat-dot" :style="{ background: c.color }"></span>
                        <span>{{ c.label }}</span>
                        <span class="dm-mode-chip">{{ c.mode }}</span>
                      </span>
                      <span class="dm-capsule-stats num">
                        <span>{{ t.avgLabel }} {{ c.avgMs ?? '--' }} ms</span>
                        <span v-if="c.minMs != null && c.maxMs != null">{{ c.minMs }}~{{ c.maxMs }}</span>
                        <span :style="{ color: c.lossPct > 0 ? '#e11d48' : '#16a34a', fontWeight: 800 }">{{ t.packetLoss }} {{ c.lossPct }}%</span>
                      </span>
                    </div>
                    <div class="dm-capsule-bar">
                      <span
                        v-for="(cap, idx) in c.capsules"
                        :key="idx"
                        class="dm-cap"
                        :class="cap.tier"
                        :title="cap.rtt != null ? `${cap.rtt} ms / ${cap.loss ?? 0}%` : '--'"
                      ></span>
                    </div>
                  </div>
                </div>
                <div class="dm-capsule-legend">
                  <span class="dm-legend-item"><span class="lat-dot" style="background: #4ade80"></span>{{ t.capsuleNormal }}</span>
                  <span class="dm-legend-item"><span class="lat-dot" style="background: #facc15"></span>{{ t.capsuleMinorLoss }}</span>
                  <span class="dm-legend-item"><span class="lat-dot" style="background: #fb7185"></span>{{ t.capsuleSevereLoss }}</span>
                </div>
              </div>

              <!-- Card 2: Latency Curve (Image 2 Top-Right) -->
              <div class="dm-comic-panel">
                <div class="dm-comic-panel-head">
                  <span class="dm-comic-panel-title">{{ t.latencyCurveTitle }}</span>
                  <div class="dm-comic-panel-inline num">
                    <span v-for="c in latencyCapsules.slice(0, 4)" :key="c.key" style="display: inline-flex; align-items: center; gap: 4px">
                      <span class="lat-dot" :style="{ background: c.color }"></span>
                      <span>{{ c.label }} {{ c.latestPing ? c.latestPing.text : '--' }}</span>
                    </span>
                  </div>
                </div>
                <div class="dm-comic-chart-box"><canvas ref="pingCanvas"></canvas></div>
              </div>

              <!-- Card 3: CPU & Load Dual-Axis (Image 2 Middle-Left) -->
              <div class="dm-comic-panel">
                <div class="dm-comic-panel-head">
                  <span class="dm-comic-panel-title">{{ t.cpu }}</span>
                  <div class="dm-comic-panel-inline num">
                    <span style="display: inline-flex; align-items: center; gap: 4px">
                      <span class="lat-dot" style="background: #6bb8f0"></span>
                      <span>CPU {{ cpuPct.toFixed(1) }}%</span>
                    </span>
                    <span style="display: inline-flex; align-items: center; gap: 4px">
                      <span class="lat-dot" style="background: #a78bfa"></span>
                      <span>{{ t.loadShort }} {{ loadAvg ? loadAvg.l1.toFixed(2) : '--' }}</span>
                    </span>
                  </div>
                </div>
                <div class="dm-comic-chart-box"><canvas ref="cpuLoadCanvas"></canvas></div>
              </div>

              <!-- Card 4: RAM (Image 2 Middle-Right) -->
              <div class="dm-comic-panel">
                <div class="dm-comic-panel-head">
                  <span class="dm-comic-panel-title">{{ t.ramLabel }}</span>
                  <div class="dm-comic-panel-inline num">
                    <span style="display: inline-flex; align-items: center; gap: 4px">
                      <span class="lat-dot" style="background: #ec6a9c"></span>
                      <span>{{ t.ramLabel }} {{ formatMb(server.ram_used) }}</span>
                    </span>
                  </div>
                </div>
                <div class="dm-comic-chart-box"><canvas ref="ramCanvas"></canvas></div>
              </div>

              <!-- Card 5: Disk (Image 2 Bottom-Left) -->
              <div class="dm-comic-panel">
                <div class="dm-comic-panel-head">
                  <span class="dm-comic-panel-title">{{ t.diskLabel }}</span>
                  <div class="dm-comic-panel-inline num">
                    <span style="display: inline-flex; align-items: center; gap: 4px">
                      <span class="lat-dot" style="background: #22c55e"></span>
                      <span>{{ t.diskLabel }} {{ formatMb(server.disk_used) }}</span>
                    </span>
                  </div>
                </div>
                <div class="dm-comic-chart-box"><canvas ref="diskCanvas"></canvas></div>
              </div>

              <!-- Card 6: Network (Image 2 Bottom-Right) -->
              <div class="dm-comic-panel">
                <div class="dm-comic-panel-head">
                  <span class="dm-comic-panel-title">{{ t.network }}</span>
                  <div class="dm-comic-panel-inline num">
                    <span style="display: inline-flex; align-items: center; gap: 4px">
                      <span class="lat-dot" style="background: #ec6a9c"></span>
                      <span>{{ t.upload }} {{ formatSpeed(server.net_out_speed) }}</span>
                    </span>
                    <span style="display: inline-flex; align-items: center; gap: 4px">
                      <span class="lat-dot" style="background: #22c55e"></span>
                      <span>{{ t.download }} {{ formatSpeed(server.net_in_speed) }}</span>
                    </span>
                  </div>
                </div>
                <div class="dm-comic-chart-box"><canvas ref="netCanvas"></canvas></div>
              </div>

              <!-- Conditional Disk I/O & GPU -->
              <div v-if="hasDiskIoHistory" class="dm-comic-panel">
                <div class="dm-comic-panel-head">
                  <span class="dm-comic-panel-title">{{ t.diskIoChartTitle }}</span>
                </div>
                <div class="dm-comic-chart-box"><canvas ref="diskIoCanvas"></canvas></div>
              </div>
              <div v-if="hasGpuHistory" class="dm-comic-panel">
                <div class="dm-comic-panel-head">
                  <span class="dm-comic-panel-title">{{ t.gpuChartTitle }}</span>
                </div>
                <div class="dm-comic-chart-box"><canvas ref="gpuCanvas"></canvas></div>
              </div>
            </div>
          </main>
        </div>
      </section>
    </div>
  </Teleport>
</template>
