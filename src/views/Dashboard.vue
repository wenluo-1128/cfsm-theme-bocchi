<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { appState, getClients, initApp } from '../composables/useAppState.js'
import { MESSAGES } from '../utils/i18n.js'
import { createThrottleFlusher, isServerOnline, mergeServerSample } from '../utils/metrics.js'
import { STICKERS } from '../utils/stickers.js'
import { LiveSocketManager } from '../utils/ws.js'
import TopHeader from '../components/TopHeader.vue'
import ServerCard from '../components/ServerCard.vue'
import ServerTable from '../components/ServerTable.vue'
import ServerDetailModal from '../components/ServerDetailModal.vue'
import BocchiMascot from '../components/BocchiMascot.vue'
import WsTimeoutBanner from '../components/WsTimeoutBanner.vue'

const props = defineProps({
  refreshNonce: { type: Number, default: 0 }
})

const t = computed(() => MESSAGES[appState.lang] || MESSAGES.zh)

const servers = ref([])
const selectedServerRef = ref(null)
const stats = ref({
  total: 0,
  online: 0,
  offline: 0,
  globalSpeedIn: 0,
  globalSpeedOut: 0,
  globalNetRx: 0,
  globalNetTx: 0
})
const sysConfig = ref({})
const loading = ref(false)
const loadError = ref('')
const wsStatus = ref('connecting')
const wsTimedOut = ref(false)

const searchText = ref('')
const activeGroup = ref('ALL')
const statusFilter = ref('ALL')

let wsManager = null
let flusher = null
let hasLoadedOnce = false

const groups = computed(() => {
  const set = new Set()
  for (const s of servers.value) {
    set.add(s.server_group || 'Default')
  }
  return ['ALL', ...Array.from(set)]
})

const filteredServers = computed(() => {
  const kw = searchText.value.trim().toLowerCase()
  return servers.value.filter((s) => {
    const grp = s.server_group || 'Default'
    if (activeGroup.value !== 'ALL' && grp !== activeGroup.value) return false
    const on = isServerOnline(s)
    if (statusFilter.value === 'ONLINE' && !on) return false
    if (statusFilter.value === 'OFFLINE' && on) return false
    if (kw) {
      const hay = `${s.name || ''} ${s.tags || ''} ${s.region || ''} ${grp}`.toLowerCase()
      if (!hay.includes(kw)) return false
    }
    return true
  })
})

function recomputeLiveStats() {
  let online = 0
  let speedIn = 0
  let speedOut = 0
  let netRx = 0
  let netTx = 0
  for (const s of servers.value) {
    if (isServerOnline(s)) {
      online += 1
      speedIn += Number(s.net_in_speed || 0)
      speedOut += Number(s.net_out_speed || 0)
    }
    netRx += Number(s.net_rx_monthly ?? s.net_rx ?? 0)
    netTx += Number(s.net_tx_monthly ?? s.net_tx ?? 0)
  }
  stats.value = {
    ...stats.value,
    total: servers.value.length,
    online,
    offline: Math.max(0, servers.value.length - online),
    globalSpeedIn: speedIn,
    globalSpeedOut: speedOut,
    globalNetRx: netRx,
    globalNetTx: netTx
  }
}

function applyFlushedBatch(batchMap) {
  if (!batchMap || Object.keys(batchMap).length === 0) return
  servers.value = servers.value.map((srv) => {
    const key = `${srv._apiIndex || 0}:${srv.id}`
    const sample = batchMap[key]
    return sample ? mergeServerSample(srv, sample) : srv
  })
  recomputeLiveStats()
}

function setupLiveWs(targets) {
  if (!flusher) {
    flusher = createThrottleFlusher(applyFlushedBatch, 1000)
  }
  if (wsManager) {
    wsManager.destroy()
  }
  const clients = getClients()
  wsManager = new LiveSocketManager({
    mode: 'all',
    targets,
    getJwt: () => clients[0]?.getJwt() || '',
    timeoutMinutes: Number(appState.config?.frontend_ws_timeout_minutes || 0),
    onUpdates: (updates, baseUrl) => {
      const apiIdx = Math.max(0, clients.findIndex((c) => c.baseUrl === baseUrl))
      for (const u of updates) {
        const samples = Array.isArray(u.samples) ? u.samples : []
        for (const s of samples) {
          flusher.push(`${apiIdx}:${u.serverId}`, s)
        }
      }
    },
    onStatusChange: (status) => {
      wsStatus.value = status
    },
    onTimeout: () => {
      wsTimedOut.value = true
    },
    onVisibleRefresh: async () => {
      await fetchInitialServers(false)
    }
  })
  wsManager.start()
}

async function fetchInitialServers(initWs = true) {
  const clients = getClients()
  loading.value = true
  loadError.value = ''
  try {
    const results = await Promise.all(clients.map((c) => c.fetchServers()))
    const allServers = []
    const targets = []
    const aggStats = {
      total: 0,
      online: 0,
      offline: 0,
      globalSpeedIn: 0,
      globalSpeedOut: 0,
      globalNetRx: 0,
      globalNetTx: 0
    }

    results.forEach((res, apiIndex) => {
      const list = Array.isArray(res?.servers) ? res.servers : []
      const ids = []
      const replayMap = new Map()
      for (const upd of res?.latestReportUpdates || []) {
        if (upd?.serverId && Array.isArray(upd.samples) && upd.samples.length > 0) {
          replayMap.set(upd.serverId, upd.samples)
        }
      }
      for (const item of list) {
        let srv = { ...item, _apiIndex: apiIndex }
        const replaySamples = replayMap.get(item.id)
        if (replaySamples) {
          for (const sample of replaySamples) {
            srv = mergeServerSample(srv, sample)
          }
        }
        allServers.push(srv)
        ids.push(item.id)
      }
      if (ids.length > 0) {
        targets.push({ baseUrl: clients[apiIndex].baseUrl, ids })
      }
      if (res?.stats) {
        aggStats.total += Number(res.stats.total || 0)
        aggStats.online += Number(res.stats.online || 0)
        aggStats.offline += Number(res.stats.offline || 0)
        aggStats.globalSpeedIn += Number(res.stats.globalSpeedIn || 0)
        aggStats.globalSpeedOut += Number(res.stats.globalSpeedOut || 0)
        aggStats.globalNetRx += Number(res.stats.globalNetRx || 0)
        aggStats.globalNetTx += Number(res.stats.globalNetTx || 0)
      }
      if (apiIndex === 0 && res?.sysConfig) {
        sysConfig.value = res.sysConfig
      }
    })

    servers.value = allServers
    stats.value = aggStats
    hasLoadedOnce = true
    if (initWs && targets.length > 0) {
      setupLiveWs(targets)
    }
  } catch (e) {
    if (e?.status !== 401 && e?.status !== 403) {
      loadError.value = e?.message || 'Failed to load servers'
    }
  } finally {
    loading.value = false
  }
}

const activeLiveServer = computed(() => {
  if (!selectedServerRef.value) return null
  return (
    servers.value.find(
      (s) => s.id === selectedServerRef.value.id && (s._apiIndex || 0) === selectedServerRef.value.apiIndex
    ) || null
  )
})

function openServer(srv) {
  selectedServerRef.value = { id: srv.id, apiIndex: srv._apiIndex || 0 }
}

function resumeWs() {
  wsTimedOut.value = false
  wsManager?.continueAfterTimeout()
}

onMounted(async () => {
  await initApp()
  if (!appState.needsTurnstile && !appState.needsAuth && !hasLoadedOnce) {
    await fetchInitialServers(true)
  }
})

watch(
  () => props.refreshNonce,
  async () => {
    if (!appState.needsTurnstile && !appState.needsAuth) {
      await fetchInitialServers(true)
    }
  }
)

onBeforeUnmount(() => {
  wsManager?.destroy()
  flusher?.clear()
})
</script>

<template>
  <div>
    <TopHeader :stats="stats" :ws-status="wsStatus" :t="t" />

    <WsTimeoutBanner v-if="wsTimedOut" :t="t" @resume="resumeWs" />

    <div v-if="loadError" class="timeout-banner glass">
      <span>{{ loadError }}</span>
    </div>

    <section class="toolbar glass">
      <div class="toolbar-left">
        <div class="search-wrap">
          <span class="search-icon" aria-hidden="true">🔍</span>
          <input
            v-model="searchText"
            class="search-input"
            type="search"
            :placeholder="t.searchPlaceholder"
          />
        </div>
        <div class="segmented">
          <button
            v-for="grp in groups"
            :key="grp"
            type="button"
            class="chip-btn"
            :class="{ active: activeGroup === grp }"
            @click="activeGroup = grp"
          >
            {{ grp === 'ALL' ? t.allGroups : grp }}
          </button>
        </div>
      </div>

      <div class="toolbar-right">
        <div class="segmented">
          <button type="button" class="chip-btn" :class="{ active: statusFilter === 'ALL' }" @click="statusFilter = 'ALL'">{{ t.allStatus }}</button>
          <button type="button" class="chip-btn" :class="{ active: statusFilter === 'ONLINE' }" @click="statusFilter = 'ONLINE'">{{ t.onlineOnly }}</button>
          <button type="button" class="chip-btn" :class="{ active: statusFilter === 'OFFLINE' }" @click="statusFilter = 'OFFLINE'">{{ t.offlineOnly }}</button>
        </div>
        <div class="segmented">
          <button type="button" class="chip-btn" :class="{ active: appState.themeOptions.layout === 'cards' }" @click="appState.themeOptions.layout = 'cards'">{{ t.cardView }}</button>
          <button type="button" class="chip-btn" :class="{ active: appState.themeOptions.layout === 'table' }" @click="appState.themeOptions.layout = 'table'">{{ t.tableView }}</button>
        </div>
      </div>
    </section>

    <div v-if="loading && servers.length === 0" class="info-tile glass" style="text-align: center; padding: 36px">
      Loading...
    </div>

    <div v-else-if="filteredServers.length === 0" class="info-tile glass" style="text-align: center; padding: 36px">
      <img :src="STICKERS.mango" alt="" style="width: 112px; height: 112px; object-fit: contain; margin-bottom: 10px" />
      <div>{{ t.noServers }}</div>
    </div>

    <ServerTable
      v-else-if="appState.themeOptions.layout === 'table'"
      :servers="filteredServers"
      :sys-config="sysConfig"
      :t="t"
      @open="openServer"
    />

    <section
      v-else
      class="cards-grid"
      :class="{ compact: appState.themeOptions.density === 'compact' }"
    >
      <ServerCard
        v-for="srv in filteredServers"
        :key="`${srv._apiIndex || 0}:${srv.id}`"
        :server="srv"
        :sys-config="sysConfig"
        :t="t"
        @open="openServer"
      />
    </section>

    <BocchiMascot :servers="servers" />

    <ServerDetailModal
      v-if="selectedServerRef"
      :server-id="selectedServerRef.id"
      :api-index="selectedServerRef.apiIndex"
      :live-server="activeLiveServer"
      :sys-config="sysConfig"
      :ws-status="wsStatus"
      :t="t"
      @close="selectedServerRef = null"
    />
  </div>
</template>
