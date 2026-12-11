export const ONLINE_THRESHOLD_MS = 5 * 60 * 1000

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function copySafeEntries(src) {
  const out = {}
  if (!src || typeof src !== 'object') return out
  for (const [k, v] of Object.entries(src)) {
    if (!DANGEROUS_KEYS.has(k)) {
      out[k] = v
    }
  }
  return out
}

export function parseGpuInfo(raw) {
  if (Array.isArray(raw)) return raw
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

export function extractSampleData(sample) {
  if (!sample || typeof sample !== 'object') return {}
  return sample.data || sample.payload || sample.metrics || sample
}

export function mergeServerSample(server = {}, sample = {}) {
  const payload = extractSampleData(sample)
  const merged = copySafeEntries(server)

  for (const [k, v] of Object.entries(payload)) {
    if (v === undefined || DANGEROUS_KEYS.has(k)) continue
    if (k === 'gpu_info') {
      merged.gpu_info = parseGpuInfo(v)
    } else if (k === 'disk') {
      if (v && typeof v === 'object') {
        merged.disk = copySafeEntries(v)
      }
    } else {
      merged[k] = v
    }
  }

  if (!Array.isArray(merged.gpu_info) && merged.gpu_info !== undefined) {
    merged.gpu_info = parseGpuInfo(merged.gpu_info)
  }

  const ts = sample?.ts || payload?.timestamp || payload?.last_updated
  if (ts) {
    merged.last_updated = ts
    merged.timestamp = ts
  }

  return merged
}

export function mergeSamplePair(prev, next) {
  if (!prev) return copySafeEntries(next)
  const prevHasWrapper = prev && (prev.data || prev.payload || prev.metrics)
  const nextHasWrapper = next && (next.data || next.payload || next.metrics)
  if (!prevHasWrapper && !nextHasWrapper) {
    return { ...copySafeEntries(prev), ...copySafeEntries(next) }
  }
  const mergedData = { ...copySafeEntries(extractSampleData(prev)), ...copySafeEntries(extractSampleData(next)) }
  return {
    ts: next?.ts || prev?.ts,
    data: mergedData
  }
}

export function formatPing(val) {
  if (val === false || val === undefined) return null
  if (val === null) return { text: 'Timeout', timeout: true, value: null }
  const num = Number(val)
  if (Number.isNaN(num)) return null
  const rounded = Number.isInteger(num) ? String(num) : num.toFixed(1)
  return { text: `${rounded} ms`, timeout: false, value: num }
}

export function formatLoss(val) {
  if (val === false || val === undefined) return null
  if (val === null) return { text: 'Timeout', timeout: true, value: null }
  const num = Number(val)
  if (Number.isNaN(num)) return null
  const rounded = Number.isInteger(num) ? String(num) : num.toFixed(1)
  return { text: `${rounded}%`, timeout: false, value: num }
}

export function isServerOnline(server, now = Date.now()) {
  const ts = Number(server?.last_updated || 0)
  return ts > 0 && (now - ts) < ONLINE_THRESHOLD_MS
}

export function getBocchiMood(server, now = Date.now()) {
  if (!isServerOnline(server, now)) {
    return {
      id: 'mango-box',
      badgeZh: '完熟芒果箱',
      badgeEn: 'Mango Box',
      quoteZh: '离线中……请不要打开箱子……',
      quoteEn: 'Offline... please do not open the box...'
    }
  }
  const cpu = Number(server?.cpu || 0)
  const ramTotal = Number(server?.ram_total || 0)
  const ramUsed = Number(server?.ram_used || 0)
  const ramPct = ramTotal > 0 ? (ramUsed / ramTotal) * 100 : 0

  if (cpu >= 80 || ramPct >= 85) {
    return {
      id: 'meltdown',
      badgeZh: '社恐过载',
      badgeEn: 'Meltdown',
      quoteZh: '咿呀——！负载太高要融化掉了！',
      quoteEn: 'Gyah!! Load is too high, melting down!'
    }
  }
  if (cpu >= 50 || ramPct >= 65) {
    return {
      id: 'nervous',
      badgeZh: '紧张颤抖',
      badgeEn: 'Nervous',
      quoteZh: '有、有点忙不过来了……',
      quoteEn: 'G-getting a little busy here...'
    }
  }
  return {
    id: 'shredding',
    badgeZh: '吉他稳定演奏',
    badgeEn: 'Shredding',
    quoteZh: '今天的 Live 状态绝佳！',
    quoteEn: 'Smooth riffing on stage!'
  }
}

export function formatPrice(price, currency = '$', cycle = 'month') {
  const raw = String(price ?? '').trim()
  if (!raw) return null
  if (raw === '0' || raw === '-1') {
    return { free: true, text: 'Free' }
  }
  return { free: false, text: `${currency || '$'}${raw}/${cycle || 'month'}` }
}

export function formatBytes(bytes) {
  const n = Number(bytes || 0)
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let idx = 0
  let v = n
  while (v >= 1024 && idx < units.length - 1) {
    v /= 1024
    idx += 1
  }
  const digits = idx === 0 ? 0 : (v >= 100 ? 1 : 2)
  return `${v.toFixed(digits)} ${units[idx]}`
}

export function formatSpeed(bps) {
  const n = Number(bps || 0)
  if (!Number.isFinite(n) || n <= 0) return '0 B/s'
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s']
  let idx = 0
  let v = n
  while (v >= 1024 && idx < units.length - 1) {
    v /= 1024
    idx += 1
  }
  return `${v.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`
}

export function formatMb(mb) {
  const n = Number(mb || 0)
  if (!Number.isFinite(n) || n <= 0) return '0 MB'
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} TB`
  if (n >= 1024) return `${(n / 1024).toFixed(2)} GB`
  return `${Math.round(n)} MB`
}

export function formatUptime(bootTime, now = Date.now()) {
  const boot = Number(bootTime || 0)
  if (!boot) return '--'
  const diffSec = Math.max(0, Math.floor((now - (boot < 1e12 ? boot * 1000 : boot)) / 1000))
  const days = Math.floor(diffSec / 86400)
  const hours = Math.floor((diffSec % 86400) / 3600)
  const mins = Math.floor((diffSec % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}

export function getOsIconPath(osName) {
  const s = String(osName || '').toLowerCase()
  const rules = [
    ['ubuntu', 'os-ubuntu.svg'],
    ['debian', 'os-debian.svg'],
    ['alpine', 'os-alpine.webp'],
    ['centos', 'os-centos.svg'],
    ['rocky', 'os-rocky.svg'],
    ['alma', 'os-alma.svg'],
    ['fedora', 'os-fedora.svg'],
    ['arch', 'os-arch.svg'],
    ['armbian', 'os-armbian.png'],
    ['gentoo', 'os-gentoo.svg'],
    ['manjaro', 'os-manjaro-.svg'],
    ['mint', 'os-mint.svg'],
    ['nix', 'os-nix.svg'],
    ['opensuse', 'os-openSUSE.svg'],
    ['opencloud', 'os-opencloud.svg'],
    ['oracle', 'os-oracle.svg'],
    ['proxmox', 'os-proxmox.ico'],
    ['redhat', 'os-redhat.svg'],
    ['alibaba', 'os-alibaba.svg'],
    ['windows', 'os-windows.svg'],
    ['darwin', 'os-macos.svg'],
    ['macos', 'os-macos.svg'],
    ['openwrt', 'os-openwrt.svg'],
    ['synology', 'os-synology.ico'],
    ['dsm', 'os-synology.ico']
  ]
  for (const [kw, file] of rules) {
    if (s.includes(kw)) return `/os-icons/${file}`
  }
  return '/os-icons/os-unknown.svg'
}

export function getFlagPath(region) {
  const code = String(region || '').trim().toLowerCase()
  if (!code || !/^[a-z]{2,3}$/.test(code)) return '/flags/xx.svg'
  return `/flags/${code}.svg`
}

export function createThrottleFlusher(onFlush, intervalMs = 1000, timers = globalThis) {
  const pending = new Map()
  let timerId = null

  const flush = () => {
    timerId = null
    if (pending.size === 0) return
    const snapshot = Object.fromEntries(pending.entries())
    pending.clear()
    onFlush(snapshot)
  }

  return {
    push(serverId, sample) {
      if (!serverId) return
      const prev = pending.get(serverId)
      pending.set(serverId, mergeSamplePair(prev, sample))
      if (!timerId) {
        timerId = timers.setTimeout(flush, intervalMs)
      }
    },
    clear() {
      if (timerId) {
        timers.clearTimeout(timerId)
        timerId = null
      }
      pending.clear()
    }
  }
}

const GB_BYTES = 1024 ** 3

export function parseLoadAvg(raw) {
  if (typeof raw !== 'string') return null
  const parts = raw.trim().split(/\s+/)
  if (parts.length < 3) return null
  const l1 = Number(parts[0])
  const l5 = Number(parts[1])
  const l15 = Number(parts[2])
  if (!Number.isFinite(l1) || !Number.isFinite(l5) || !Number.isFinite(l15)) return null
  return { l1, l5, l15 }
}

export function loadLevel(val, cores = 1) {
  const n = Number(val)
  if (!Number.isFinite(n) || n < 0) return 'ok'
  const c = Number(cores) > 0 ? Number(cores) : 1
  const ratio = n / c
  if (ratio >= 1.0) return 'hot'
  if (ratio >= 0.7) return 'warn'
  return 'ok'
}

export function computeTrafficQuota(server = {}) {
  const rx = Number(server?.net_rx_monthly ?? server?.net_rx ?? 0) || 0
  const tx = Number(server?.net_tx_monthly ?? server?.net_tx ?? 0) || 0
  const calcType = ['total', 'dl', 'ul', 'max'].includes(server?.traffic_calc_type)
    ? server.traffic_calc_type
    : 'total'

  let usedBytes = rx + tx
  if (calcType === 'dl') usedBytes = rx
  else if (calcType === 'ul') usedBytes = tx
  else if (calcType === 'max') usedBytes = Math.max(rx, tx)

  const rawLimit = Number(server?.traffic_limit)
  const hasLimit = Number.isFinite(rawLimit) && rawLimit > 0
  const limitBytes = hasLimit ? rawLimit * GB_BYTES : 0
  const percent = hasLimit ? Math.min(100, Math.max(0, (usedBytes / limitBytes) * 100)) : 0
  const resetDayNum = Number(server?.reset_day)
  const resetDay = Number.isInteger(resetDayNum) && resetDayNum >= 1 && resetDayNum <= 31 ? resetDayNum : 1

  return { usedBytes, limitBytes, percent, hasLimit, calcType, resetDay }
}

export function computeExpireDaysLeft(expireDate, now = Date.now()) {
  if (typeof expireDate !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expireDate.trim())
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const expireUtc = Date.UTC(year, month - 1, day)
  const probeDate = new Date(expireUtc)
  if (probeDate.getUTCFullYear() !== year || probeDate.getUTCMonth() !== month - 1 || probeDate.getUTCDate() !== day) {
    return null
  }
  const nowDate = new Date(now)
  const todayUtc = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate())
  const days = Math.round((expireUtc - todayUtc) / 86400000)
  return {
    days,
    expired: days <= 0,
    urgent: days > 0 && days <= 7
  }
}

export function buildProbeMatrix(server = {}, config = {}) {
  const cfg = config || {}
  const defs = [
    { key: 'ct', pKey: 'ping_ct', lKey: 'loss_ct', label: cfg.custom_ct_name || '电信', color: '#ec6a9c' },
    { key: 'cu', pKey: 'ping_cu', lKey: 'loss_cu', label: cfg.custom_cu_name || '联通', color: '#f9d34a' },
    { key: 'cm', pKey: 'ping_cm', lKey: 'loss_cm', label: cfg.custom_cm_name || '移动', color: '#6bb8f0' },
    { key: 'bd', pKey: 'ping_bd', lKey: 'loss_bd', label: cfg.custom_bd_name || 'BGP', color: '#f25f6b' },
    { key: 'node_1', pKey: 'ping_node_1', lKey: 'loss_node_1', label: cfg.node_1_name || 'Node 1', color: '#a78bfa' },
    { key: 'node_2', pKey: 'ping_node_2', lKey: 'loss_node_2', label: cfg.node_2_name || 'Node 2', color: '#22c55e' },
    { key: 'node_3', pKey: 'ping_node_3', lKey: 'loss_node_3', label: cfg.node_3_name || 'Node 3', color: '#fb923c' },
    { key: 'node_4', pKey: 'ping_node_4', lKey: 'loss_node_4', label: cfg.node_4_name || 'Node 4', color: '#f472b6' }
  ]

  const out = []
  for (const def of defs) {
    const ping = formatPing(server?.[def.pKey])
    const loss = formatLoss(server?.[def.lKey])
    if (ping === null && loss === null) continue

    let tier = 'good'
    if (ping?.timeout || ping == null) {
      tier = 'timeout'
    } else if (ping.value > 350) {
      tier = 'high'
    } else if (ping.value > 150) {
      tier = 'mid'
    }

    out.push({
      key: def.key,
      label: def.label,
      color: def.color,
      ping,
      loss,
      tier
    })
  }
  return out
}

export function mergeDetailAndLive(detailSnapshot = null, liveServer = null) {
  if (!detailSnapshot && !liveServer) return null
  if (!detailSnapshot) return copySafeEntries(liveServer)
  if (!liveServer) return copySafeEntries(detailSnapshot)

  const detailTs = Number(detailSnapshot.last_updated || 0)
  const liveTs = Number(liveServer.last_updated || 0)
  const merged = copySafeEntries(detailSnapshot)

  for (const [k, v] of Object.entries(liveServer)) {
    if (v === undefined || v === null || v === '' || DANGEROUS_KEYS.has(k)) continue
    if (k === 'sysConfig' || k === 'latestReportUpdates') continue
    if (liveTs >= detailTs || merged[k] === undefined || merged[k] === '') {
      if (k === 'gpu_info') {
        merged.gpu_info = parseGpuInfo(v)
      } else if (k === 'disk' && typeof v === 'object') {
        merged.disk = copySafeEntries(v)
      } else {
        merged[k] = v
      }
    }
  }
  return merged
}

const REGION_ZH = {
  CN: '中国',
  US: '美国',
  TW: '中国台湾',
  HK: '中国香港',
  MO: '中国澳门',
  JP: '日本',
  SG: '新加坡',
  KR: '韩国',
  DE: '德国',
  GB: '英国',
  UK: '英国',
  FR: '法国',
  NL: '荷兰',
  CA: '加拿大',
  AU: '澳大利亚',
  RU: '俄罗斯',
  MY: '马来西亚',
  TH: '泰国',
  VN: '越南',
  IN: '印度'
}

const REGION_EN = {
  CN: 'China',
  US: 'United States',
  TW: 'Taiwan, China',
  HK: 'Hong Kong, China',
  MO: 'Macau, China',
  JP: 'Japan',
  SG: 'Singapore',
  KR: 'South Korea',
  DE: 'Germany',
  GB: 'United Kingdom',
  UK: 'United Kingdom',
  FR: 'France',
  NL: 'Netherlands',
  CA: 'Canada',
  AU: 'Australia',
  RU: 'Russia',
  MY: 'Malaysia',
  TH: 'Thailand',
  VN: 'Vietnam',
  IN: 'India'
}

export function formatRegionLabel(region, lang = 'zh') {
  const code = String(region || '').trim().toUpperCase()
  if (!code) return '--'
  const dict = lang === 'zh' ? REGION_ZH : REGION_EN
  return dict[code] || code
}

function classifyPingBlockTier(val) {
  if (val === false || val === undefined) return 'empty'
  if (val === null) return 'timeout'
  const n = Number(val)
  if (!Number.isFinite(n)) return 'empty'
  if (n > 350) return 'high'
  if (n > 150) return 'mid'
  return 'good'
}

function classifyLossBlockTier(val) {
  if (val === false || val === undefined) return 'empty'
  if (val === null) return 'timeout'
  const n = Number(val)
  if (!Number.isFinite(n)) return 'empty'
  if (n >= 10) return 'bad'
  if (n > 0) return 'warn'
  return 'good'
}

function rightAlignBlocks(arr, slots, getter, classifier) {
  const clean = Array.isArray(arr) ? arr.slice(-slots) : []
  const pad = Math.max(0, slots - clean.length)
  const out = []
  for (let i = 0; i < pad; i++) {
    out.push({ tier: 'empty', value: null })
  }
  for (const item of clean) {
    const val = getter(item)
    out.push({ tier: classifier(val), value: val })
  }
  return out
}

export function buildCarrierHistoryStrips(server = {}, config = {}, slots = 16) {
  const cfg = config || {}
  const defs = [
    { key: 'ct', pKey: 'ping_ct', lKey: 'loss_ct', label: cfg.custom_ct_name || '电信', color: '#ec6a9c' },
    { key: 'cu', pKey: 'ping_cu', lKey: 'loss_cu', label: cfg.custom_cu_name || '联通', color: '#f9d34a' },
    { key: 'cm', pKey: 'ping_cm', lKey: 'loss_cm', label: cfg.custom_cm_name || '移动', color: '#6bb8f0' },
    { key: 'bd', pKey: 'ping_bd', lKey: 'loss_bd', label: cfg.custom_bd_name || 'BGP', color: '#f25f6b' }
  ]

  const pingArr = Array.isArray(server?.ping) ? server.ping : []
  const lossArr = Array.isArray(server?.loss) ? server.loss : []
  const out = []

  for (const def of defs) {
    const ping = formatPing(server?.[def.pKey])
    const loss = formatLoss(server?.[def.lKey])
    const hasHistPing = pingArr.some((pt) => pt && pt[def.key] !== false && pt[def.key] !== undefined)
    if (ping === null && loss === null && !hasHistPing) continue

    const pingBlocks = pingArr.length > 0
      ? rightAlignBlocks(pingArr, slots, (pt) => pt?.[def.key], classifyPingBlockTier)
      : rightAlignBlocks(
          ping ? [server?.[def.pKey]] : [],
          slots,
          (v) => v,
          classifyPingBlockTier
        )

    const lossBlocks = lossArr.length > 0
      ? rightAlignBlocks(lossArr, slots, (pt) => pt?.[def.key], classifyLossBlockTier)
      : rightAlignBlocks(
          loss ? [server?.[def.lKey]] : [],
          slots,
          (v) => v,
          classifyLossBlockTier
        )

    out.push({
      key: def.key,
      label: def.label,
      color: def.color,
      ping,
      loss,
      pingBlocks,
      lossBlocks
    })
  }
  return out
}

function classifyCapsuleTier(rtt, loss) {
  if (rtt === null || loss === null) return 'bad'
  const lNum = Number(loss)
  if (Number.isFinite(lNum)) {
    if (lNum >= 10) return 'bad'
    if (lNum > 0) return 'warn'
  }
  const rNum = Number(rtt)
  if (Number.isFinite(rNum)) {
    return 'ok'
  }
  return 'empty'
}

export function buildModalLatencyCapsules(historyRows = [], server = {}, config = {}, slots = 40) {
  const cfg = config || {}
  const defs = [
    { key: 'ct', pKey: 'ping_ct', lKey: 'loss_ct', label: cfg.custom_ct_name || '电信', color: '#ec6a9c' },
    { key: 'cu', pKey: 'ping_cu', lKey: 'loss_cu', label: cfg.custom_cu_name || '联通', color: '#f9d34a' },
    { key: 'cm', pKey: 'ping_cm', lKey: 'loss_cm', label: cfg.custom_cm_name || '移动', color: '#6bb8f0' },
    { key: 'bd', pKey: 'ping_bd', lKey: 'loss_bd', label: cfg.custom_bd_name || 'BGP', color: '#f25f6b' },
    { key: 'node_1', pKey: 'ping_node_1', lKey: 'loss_node_1', label: cfg.node_1_name || 'Node 1', color: '#a78bfa' },
    { key: 'node_2', pKey: 'ping_node_2', lKey: 'loss_node_2', label: cfg.node_2_name || 'Node 2', color: '#22c55e' },
    { key: 'node_3', pKey: 'ping_node_3', lKey: 'loss_node_3', label: cfg.node_3_name || 'Node 3', color: '#fb923c' },
    { key: 'node_4', pKey: 'ping_node_4', lKey: 'loss_node_4', label: cfg.node_4_name || 'Node 4', color: '#f472b6' }
  ]

  const rows = Array.isArray(historyRows) ? historyRows : []
  const count = Math.max(1, Number(slots) || 40)
  const out = []

  for (const def of defs) {
    const livePing = formatPing(server?.[def.pKey])
    const liveLoss = formatLoss(server?.[def.lKey])
    const hasHist = rows.some((r) => r && r[def.pKey] !== false && r[def.pKey] !== undefined)
    if (livePing === null && liveLoss === null && !hasHist) continue

    const validRtts = []
    const validLosses = []
    const configuredRows = []

    for (const r of rows) {
      if (!r) continue
      const pRaw = r[def.pKey]
      const lRaw = r[def.lKey]
      if ((pRaw === false || pRaw === undefined) && (lRaw === false || lRaw === undefined)) {
        continue
      }
      if (pRaw !== false && pRaw !== undefined && pRaw !== null && Number.isFinite(Number(pRaw))) {
        validRtts.push(Number(pRaw))
      }
      if (lRaw !== false && lRaw !== undefined && lRaw !== null && Number.isFinite(Number(lRaw))) {
        validLosses.push(Number(lRaw))
      }
      configuredRows.push({ rtt: pRaw, loss: lRaw, ts: r.timestamp || null })
    }

    // Downsample / bin or right-align into `slots` capsules
    const capsules = []
    if (configuredRows.length === 0) {
      for (let i = 0; i < count - 1; i++) {
        capsules.push({ tier: 'empty', rtt: null, loss: null, ts: null })
      }
      const rttVal = server?.[def.pKey]
      const lossVal = server?.[def.lKey]
      capsules.push({
        tier: classifyCapsuleTier(rttVal, lossVal),
        rtt: rttVal === false ? null : rttVal ?? null,
        loss: lossVal === false ? null : lossVal ?? null,
        ts: server?.last_updated || null
      })
    } else if (configuredRows.length <= count) {
      const pad = count - configuredRows.length
      for (let i = 0; i < pad; i++) {
        capsules.push({ tier: 'empty', rtt: null, loss: null, ts: null })
      }
      for (const pt of configuredRows) {
        capsules.push({
          tier: classifyCapsuleTier(pt.rtt, pt.loss),
          rtt: pt.rtt ?? null,
          loss: pt.loss ?? null,
          ts: pt.ts
        })
      }
    } else {
      for (let b = 0; b < count; b++) {
        const start = Math.floor((b * configuredRows.length) / count)
        const end = Math.max(start + 1, Math.floor(((b + 1) * configuredRows.length) / count))
        const slice = configuredRows.slice(start, end)
        let worstTier = 'ok'
        let sumRtt = 0
        let cntRtt = 0
        let maxLoss = 0
        for (const pt of slice) {
          const t = classifyCapsuleTier(pt.rtt, pt.loss)
          if (t === 'bad') worstTier = 'bad'
          else if (t === 'warn' && worstTier !== 'bad') worstTier = 'warn'
          if (pt.rtt !== null && pt.rtt !== false && pt.rtt !== undefined && Number.isFinite(Number(pt.rtt))) {
            sumRtt += Number(pt.rtt)
            cntRtt += 1
          }
          if (pt.loss !== null && pt.loss !== false && pt.loss !== undefined && Number.isFinite(Number(pt.loss))) {
            maxLoss = Math.max(maxLoss, Number(pt.loss))
          }
        }
        capsules.push({
          tier: worstTier,
          rtt: cntRtt > 0 ? Math.round((sumRtt / cntRtt) * 10) / 10 : null,
          loss: maxLoss,
          ts: slice[slice.length - 1]?.ts || null
        })
      }
    }

    const avgMs = validRtts.length > 0
      ? Math.round(validRtts.reduce((a, b) => a + b, 0) / validRtts.length)
      : (livePing && !livePing.timeout ? Math.round(livePing.value) : null)
    const minMs = validRtts.length > 0 ? Math.round(Math.min(...validRtts)) : avgMs
    const maxMs = validRtts.length > 0 ? Math.round(Math.max(...validRtts)) : avgMs
    const lossPct = validLosses.length > 0
      ? Number((validLosses.reduce((a, b) => a + b, 0) / validLosses.length).toFixed(1))
      : (liveLoss && !liveLoss.timeout ? liveLoss.value : 0)

    out.push({
      key: def.key,
      label: def.label,
      color: def.color,
      mode: String(server?.ping_mode || 'TCP').toUpperCase(),
      avgMs,
      minMs,
      maxMs,
      lossPct,
      latestPing: livePing,
      latestLoss: liveLoss,
      capsules
    })
  }
  return out
}

export function resolveLatencyHours(hours) {
  const n = Number(hours)
  if (!Number.isFinite(n) || n <= 0) return 1
  return Math.max(1, n)
}
