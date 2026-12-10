<script setup>
import { computed } from 'vue'
import { appState } from '../composables/useAppState.js'
import {
  buildCarrierHistoryStrips,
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
  parseGpuInfo,
  parseLoadAvg
} from '../utils/metrics.js'
import { buildMeterBlocks, buildSpeedSparklinePath, gaugeLevel } from '../utils/visual.js'
import { getStickerUrl } from '../utils/stickers.js'

const props = defineProps({
  server: { type: Object, required: true },
  sysConfig: { type: Object, default: () => ({}) },
  speedHistory: { type: Object, default: () => ({ in: [], out: [] }) },
  t: { type: Object, required: true }
})

const emit = defineEmits(['open'])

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

const loadAvg = computed(() => parseLoadAvg(props.server.load_avg))
const load1Val = computed(() => (loadAvg.value ? loadAvg.value.l1 : 0))
const loadPct = computed(() => {
  const cores = Number(props.server.cpu_cores || 1) || 1
  return Math.min(100, Math.max(0, (load1Val.value / cores) * 100))
})

const cpuBlocks = computed(() => buildMeterBlocks(cpuPct.value, 18))
const ramBlocks = computed(() => buildMeterBlocks(ramPct.value, 18))
const diskBlocks = computed(() => buildMeterBlocks(diskPct.value, 18))
const loadBlocks = computed(() => buildMeterBlocks(loadPct.value, 18))

const cpuLvl = computed(() => gaugeLevel(cpuPct.value))
const ramLvl = computed(() => gaugeLevel(ramPct.value))
const diskLvl = computed(() => gaugeLevel(diskPct.value))
const loadLvl = computed(() => loadLevel(load1Val.value, props.server.cpu_cores))

const outSparkPoints = computed(() => buildSpeedSparklinePath(props.speedHistory?.out || [], 120, 24))
const inSparkPoints = computed(() => buildSpeedSparklinePath(props.speedHistory?.in || [], 120, 24))

const trafficQuota = computed(() => computeTrafficQuota(props.server))
const quotaPct = computed(() => {
  if (trafficQuota.value.hasLimit) return trafficQuota.value.percent
  // Unlimited plan: show an ambient indicator bar proportional to monthly usage
  return 0
})
const quotaBlocks = computed(() => buildMeterBlocks(quotaPct.value, 24))
const quotaLvl = computed(() => gaugeLevel(quotaPct.value))
const remainingBytes = computed(() =>
  trafficQuota.value.hasLimit ? Math.max(0, trafficQuota.value.limitBytes - trafficQuota.value.usedBytes) : 0
)

const carrierStrips = computed(() => buildCarrierHistoryStrips(props.server, appState.config, 16))

const tagsList = computed(() =>
  String(props.server.tags || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3)
)

const priceInfo = computed(() => {
  if (props.sysConfig?.show_price === false) return null
  return formatPrice(props.server.price, props.server.currency, props.server.billing_cycle)
})

const gpuList = computed(() => parseGpuInfo(props.server.gpu_info))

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
    class="server-card glass sc-v3"
    :class="{ offline: !online, wobble: wobbleActive }"
    @click="emit('open', server)"
  >
    <img class="mood-sticker" :src="getStickerUrl(mood.id)" alt="" />

    <!-- Header Row -->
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

    <!-- 2x2 Segmented Block Meters (Image 1 Style × Bocchi Palette) -->
    <div class="sc-meters-grid">
      <!-- CPU -->
      <div class="sc-meter-box">
        <div class="sc-meter-top">
          <span class="sc-meter-title">
            <span class="sc-mini-dot" style="background: var(--clip-blue)"></span>
            {{ t.cpu }}
          </span>
          <strong class="sc-meter-pct num">{{ cpuPct.toFixed(2) }}<small>%</small></strong>
        </div>
        <div class="sc-meter-sub num">{{ server.cpu_cores ? `${server.cpu_cores} ${t.coresUnit}` : '--' }}</div>
        <div class="sc-seg-bar" :class="'tone-' + cpuLvl">
          <span
            v-for="b in cpuBlocks"
            :key="b.index"
            class="sc-seg"
            :class="{ filled: b.filled }"
          ></span>
        </div>
      </div>

      <!-- RAM -->
      <div class="sc-meter-box">
        <div class="sc-meter-top">
          <span class="sc-meter-title">
            <span class="sc-mini-dot" style="background: var(--pink-500)"></span>
            {{ t.memory }}
          </span>
          <strong class="sc-meter-pct num">{{ ramPct.toFixed(2) }}<small>%</small></strong>
        </div>
        <div class="sc-meter-sub num">{{ formatMb(server.ram_used) }} / {{ formatMb(server.ram_total) }}</div>
        <div class="sc-seg-bar" :class="'tone-' + ramLvl">
          <span
            v-for="b in ramBlocks"
            :key="b.index"
            class="sc-seg"
            :class="{ filled: b.filled }"
          ></span>
        </div>
      </div>

      <!-- Disk -->
      <div class="sc-meter-box">
        <div class="sc-meter-top">
          <span class="sc-meter-title">
            <span class="sc-mini-dot" style="background: var(--clip-yellow)"></span>
            {{ t.disk }}
          </span>
          <strong class="sc-meter-pct num">{{ diskPct.toFixed(1) }}<small>%</small></strong>
        </div>
        <div class="sc-meter-sub num">{{ formatMb(server.disk_used) }} / {{ formatMb(server.disk_total) }}</div>
        <div class="sc-seg-bar" :class="'tone-' + diskLvl">
          <span
            v-for="b in diskBlocks"
            :key="b.index"
            class="sc-seg"
            :class="{ filled: b.filled }"
          ></span>
        </div>
      </div>

      <!-- Load -->
      <div class="sc-meter-box">
        <div class="sc-meter-top">
          <span class="sc-meter-title">
            <span class="sc-mini-dot" style="background: var(--ok-green)"></span>
            {{ t.loadShort }}
          </span>
          <strong class="sc-meter-pct num">{{ load1Val.toFixed(2) }}</strong>
        </div>
        <div class="sc-meter-sub num">
          {{ loadAvg ? `${loadAvg.l1.toFixed(2)} / ${loadAvg.l5.toFixed(2)} / ${loadAvg.l15.toFixed(2)}` : (server.load_avg || '--') }}
        </div>
        <div class="sc-seg-bar" :class="'tone-' + loadLvl">
          <span
            v-for="b in loadBlocks"
            :key="b.index"
            class="sc-seg"
            :class="{ filled: b.filled }"
          ></span>
        </div>
      </div>
    </div>

    <!-- Dual Network Live Speed + Sparkline + Monthly Outbound/Inbound + Connections -->
    <div class="sc-net-section">
      <div class="sc-net-cols">
        <!-- Upload -->
        <div class="sc-net-col">
          <div class="sc-net-head">
            <span class="sc-net-dir speed-up">↑ {{ t.upload }}</span>
            <strong class="sc-net-speed speed-up num">{{ formatSpeed(server.net_out_speed) }}</strong>
          </div>
          <div class="sc-net-wave-row">
            <svg class="sc-mini-spark" viewBox="0 0 120 24" preserveAspectRatio="none">
              <polyline
                v-if="outSparkPoints"
                fill="none"
                stroke="#ec6a9c"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                :points="outSparkPoints"
              />
            </svg>
            <span class="sc-realtime-chip">{{ t.realtimeTag }}</span>
          </div>
          <div v-if="sysConfig?.show_tf !== false" class="sc-net-period">
            <span>{{ t.periodOutbound }}</span>
            <strong class="num">{{ formatBytes(server.net_tx_monthly ?? server.net_tx) }}</strong>
          </div>
        </div>

        <!-- Download -->
        <div class="sc-net-col">
          <div class="sc-net-head">
            <span class="sc-net-dir speed-down">↓ {{ t.download }}</span>
            <strong class="sc-net-speed speed-down num">{{ formatSpeed(server.net_in_speed) }}</strong>
          </div>
          <div class="sc-net-wave-row">
            <svg class="sc-mini-spark" viewBox="0 0 120 24" preserveAspectRatio="none">
              <polyline
                v-if="inSparkPoints"
                fill="none"
                stroke="#6bb8f0"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                :points="inSparkPoints"
              />
            </svg>
            <span class="sc-realtime-chip">{{ t.realtimeTag }}</span>
          </div>
          <div v-if="sysConfig?.show_tf !== false" class="sc-net-period">
            <span>{{ t.periodInbound }}</span>
            <strong class="num">{{ formatBytes(server.net_rx_monthly ?? server.net_rx) }}</strong>
          </div>
        </div>
      </div>

      <!-- Connections Row -->
      <div class="sc-conn-row">
        <span class="sc-conn-label">{{ t.connections }}</span>
        <span class="sc-conn-vals num">
          <span>TCP <strong>{{ server.tcp_conn ?? '--' }}</strong></span>
          <span class="sc-sep">|</span>
          <span>UDP <strong>{{ server.udp_conn ?? '--' }}</strong></span>
          <template v-if="server.processes != null">
            <span class="sc-sep">|</span>
            <span>{{ t.procCount }} <strong>{{ server.processes }}</strong></span>
          </template>
        </span>
      </div>
    </div>

    <!-- Remaining / Monthly Traffic Segmented Bar -->
    <div v-if="sysConfig?.show_tf !== false" class="sc-quota-section">
      <div class="sc-quota-head">
        <span class="sc-quota-label">
          {{ trafficQuota.hasLimit ? `${t.remainingTraffic} (${trafficQuota.percent.toFixed(0)}%)` : `${t.remainingTraffic} —` }}
        </span>
        <strong class="sc-quota-val num">
          {{ trafficQuota.hasLimit ? formatBytes(remainingBytes) : formatBytes(trafficQuota.usedBytes) }}
        </strong>
      </div>
      <div class="sc-seg-bar sc-seg-wide" :class="'tone-' + quotaLvl">
        <span
          v-for="b in quotaBlocks"
          :key="b.index"
          class="sc-seg"
          :class="{ filled: b.filled }"
        ></span>
      </div>
    </div>

    <!-- Carrier Latency & Packet Loss History Block Matrix -->
    <div v-if="carrierStrips.length > 0" class="sc-probe-matrix">
      <div class="sc-probe-header">
        <span></span>
        <span class="sc-probe-col-head">{{ t.latencyCol }}</span>
        <span class="sc-probe-col-head">{{ t.lossCol }}</span>
      </div>

      <div v-for="row in carrierStrips" :key="row.key" class="sc-probe-row">
        <span class="sc-carrier-name">
          <span class="lat-dot" :style="{ background: row.color }"></span>
          <span>{{ row.label }}</span>
        </span>

        <!-- Ping Column -->
        <div class="sc-strip-cell">
          <span class="sc-strip-val num" :class="row.ping?.timeout ? 'is-bad' : ''">
            {{ row.ping ? row.ping.text : '--' }}
          </span>
          <div class="sc-blocks-16">
            <span
              v-for="(blk, idx) in row.pingBlocks"
              :key="idx"
              class="sc-hist-blk"
              :class="'ping-' + blk.tier"
            ></span>
          </div>
        </div>

        <!-- Loss Column -->
        <div class="sc-strip-cell">
          <span class="sc-strip-val num" :class="row.loss?.timeout ? 'is-bad' : ''">
            {{ row.loss ? row.loss.text : '--' }}
          </span>
          <div class="sc-blocks-16">
            <span
              v-for="(blk, idx) in row.lossBlocks"
              :key="idx"
              class="sc-hist-blk"
              :class="'loss-' + blk.tier"
            ></span>
          </div>
        </div>
      </div>
    </div>

    <!-- Footer Meta -->
    <div class="card-foot">
      <span class="num">{{ t.uptime }}: {{ formatUptime(server.boot_time) }}</span>
      <span v-if="gpuList.length > 0" class="num">GPU: {{ gpuList[0].info ?? '--' }}%</span>
      <span v-if="server.disk" class="num">IO: {{ formatSpeed(server.disk.read_bps) }}/{{ formatSpeed(server.disk.write_bps) }}</span>
      <span v-if="priceInfo">{{ priceInfo.free ? t.free : priceInfo.text }}</span>
      <span v-if="sysConfig?.show_expire !== false && server.expire_date">{{ t.expire }} {{ server.expire_date }}</span>
    </div>
  </article>
</template>
