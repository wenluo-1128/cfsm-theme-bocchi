import test from 'node:test'
import assert from 'node:assert/strict'

const metrics = await import('../src/utils/metrics.js')
const { createApiClient } = await import('../src/utils/http.js')

const req = (name) => {
  assert.ok(typeof metrics[name] === 'function', `Missing implementation: metrics.${name}`)
  return metrics[name]
}

test('parseLoadAvg parses 1m/5m/15m loads and rejects invalid inputs', () => {
  const parseLoadAvg = req('parseLoadAvg')
  assert.deepEqual(parseLoadAvg('0.13 0.16 0.17'), { l1: 0.13, l5: 0.16, l15: 0.17 })
  assert.deepEqual(parseLoadAvg(' 1.25  0.80  0.50 '), { l1: 1.25, l5: 0.8, l15: 0.5 })
  assert.equal(parseLoadAvg(''), null)
  assert.equal(parseLoadAvg(null), null)
  assert.equal(parseLoadAvg(undefined), null)
  assert.equal(parseLoadAvg('0.13 0.16'), null)
  assert.equal(parseLoadAvg('foo bar baz'), null)
})

test('loadLevel classifies load against core count safely', () => {
  const loadLevel = req('loadLevel')
  assert.equal(loadLevel(1.2, 4), 'ok')
  assert.equal(loadLevel(2.8, 4), 'warn')
  assert.equal(loadLevel(4.0, 4), 'hot')
  assert.equal(loadLevel(5.5, 4), 'hot')
  assert.equal(loadLevel(0.5, 0), 'ok')
  assert.equal(loadLevel(0.8, null), 'warn')
  assert.equal(loadLevel(NaN, 4), 'ok')
})

test('computeTrafficQuota supports total/dl/ul/max calc types and unconfigured limits', () => {
  const computeTrafficQuota = req('computeTrafficQuota')
  const GB = 1024 ** 3

  const qTotal = computeTrafficQuota({
    net_rx_monthly: 40 * GB,
    net_tx_monthly: 60 * GB,
    traffic_limit: '200',
    traffic_calc_type: 'total',
    reset_day: 15
  })
  assert.equal(qTotal.hasLimit, true)
  assert.equal(qTotal.usedBytes, 100 * GB)
  assert.equal(qTotal.limitBytes, 200 * GB)
  assert.ok(Math.abs(qTotal.percent - 50) < 1e-6)
  assert.equal(qTotal.calcType, 'total')
  assert.equal(qTotal.resetDay, 15)

  const qDl = computeTrafficQuota({
    net_rx_monthly: 25 * GB,
    net_tx_monthly: 80 * GB,
    traffic_limit: 100,
    traffic_calc_type: 'dl'
  })
  assert.equal(qDl.usedBytes, 25 * GB)
  assert.ok(Math.abs(qDl.percent - 25) < 1e-6)

  const qUl = computeTrafficQuota({
    net_rx_monthly: 25 * GB,
    net_tx_monthly: 80 * GB,
    traffic_limit: 100,
    traffic_calc_type: 'ul'
  })
  assert.equal(qUl.usedBytes, 80 * GB)
  assert.ok(Math.abs(qUl.percent - 80) < 1e-6)

  const qMax = computeTrafficQuota({
    net_rx_monthly: 25 * GB,
    net_tx_monthly: 150 * GB,
    traffic_limit: 100,
    traffic_calc_type: 'max'
  })
  assert.equal(qMax.usedBytes, 150 * GB)
  assert.equal(qMax.percent, 100)

  const qNoLimit = computeTrafficQuota({
    net_rx_monthly: 10 * GB,
    net_tx_monthly: 5 * GB,
    traffic_limit: ''
  })
  assert.equal(qNoLimit.hasLimit, false)
  assert.equal(qNoLimit.usedBytes, 15 * GB)
  assert.equal(qNoLimit.limitBytes, 0)
  assert.equal(qNoLimit.percent, 0)
})

test('computeExpireDaysLeft calculates days remaining, urgent <= 7d, and expired <= 0d', () => {
  const computeExpireDaysLeft = req('computeExpireDaysLeft')
  const now = Date.UTC(2026, 11, 10, 12, 0, 0) // 2026-12-10

  assert.equal(computeExpireDaysLeft('', now), null)
  assert.equal(computeExpireDaysLeft('invalid', now), null)

  const urgent = computeExpireDaysLeft('2026-12-17', now)
  assert.deepEqual(urgent, { days: 7, expired: false, urgent: true })

  const safe = computeExpireDaysLeft('2026-12-30', now)
  assert.deepEqual(safe, { days: 20, expired: false, urgent: false })

  const today = computeExpireDaysLeft('2026-12-10', now)
  assert.deepEqual(today, { days: 0, expired: true, urgent: false })

  const past = computeExpireDaysLeft('2026-12-05', now)
  assert.deepEqual(past, { days: -5, expired: true, urgent: false })
})

test('buildProbeMatrix preserves 3-state semantics and classifies latency tiers', () => {
  const buildProbeMatrix = req('buildProbeMatrix')
  const matrix = buildProbeMatrix(
    {
      ping_ct: 0,
      loss_ct: 0,
      ping_cu: 150,
      loss_cu: 1.5,
      ping_cm: 201,
      loss_cm: null,
      ping_bd: null,
      loss_bd: null,
      ping_node_1: false,
      loss_node_1: false,
      ping_node_2: 351,
      loss_node_2: 0,
      ping_node_3: undefined,
      ping_node_4: false
    },
    {
      custom_ct_name: 'Telecom',
      custom_cu_name: 'Unicom',
      custom_cm_name: 'Mobile',
      custom_bd_name: 'BGP',
      node_2_name: 'Tokyo'
    }
  )

  assert.equal(matrix.length, 5)
  assert.equal(matrix[0].key, 'ct')
  assert.equal(matrix[0].label, 'Telecom')
  assert.equal(matrix[0].color, '#ec6a9c')
  assert.equal(matrix[0].ping.text, '0 ms')
  assert.equal(matrix[0].loss.text, '0%')
  assert.equal(matrix[0].tier, 'good')

  assert.equal(matrix[1].key, 'cu')
  assert.equal(matrix[1].tier, 'good')
  assert.equal(matrix[1].loss.text, '1.5%')

  assert.equal(matrix[2].key, 'cm')
  assert.equal(matrix[2].tier, 'mid')
  assert.equal(matrix[2].loss.timeout, true)

  assert.equal(matrix[3].key, 'bd')
  assert.equal(matrix[3].tier, 'timeout')
  assert.equal(matrix[3].ping.timeout, true)

  assert.equal(matrix[4].key, 'node_2')
  assert.equal(matrix[4].label, 'Tokyo')
  assert.equal(matrix[4].color, '#22c55e')
  assert.equal(matrix[4].tier, 'high')
})

test('mergeDetailAndLive preserves detail-only fields and applies fresher live metrics', () => {
  const mergeDetailAndLive = req('mergeDetailAndLive')
  const detail = {
    id: 'n1',
    name: 'US Node',
    cpu_info: 'AMD EPYC 7763',
    kernel_version: '6.8.0-90-generic',
    swap_total: 2048,
    swap_used: 120,
    processes: 140,
    tcp_conn: 12,
    udp_conn: 4,
    ip_v4: '1',
    ip_v6: '0',
    last_updated: 1000,
    cpu: 10
  }
  const live = {
    id: 'n1',
    name: 'US Node',
    cpu_info: '',
    last_updated: 2000,
    cpu: 42.5,
    net_in_speed: 55000
  }
  const merged = mergeDetailAndLive(detail, live)
  assert.equal(merged.cpu_info, 'AMD EPYC 7763')
  assert.equal(merged.kernel_version, '6.8.0-90-generic')
  assert.equal(merged.swap_total, 2048)
  assert.equal(merged.processes, 140)
  assert.equal(merged.cpu, 42.5)
  assert.equal(merged.net_in_speed, 55000)
  assert.equal(merged.last_updated, 2000)
})

test('createApiClient.fetchHistory supports suppressAuthCallback for unauthenticated >24h checks', async () => {
  const map = new Map()
  const storage = {
    getItem(k) { return map.has(k) ? map.get(k) : null },
    setItem(k, v) { map.set(k, String(v)) },
    removeItem(k) { map.delete(k) }
  }
  let authCalled = 0
  const client = createApiClient({
    baseUrl: 'https://status.example.com',
    storage,
    onAuthRequired: () => { authCalled += 1 },
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: 'Unauthorized', code: 401 })
    })
  })

  await assert.rejects(
    () => client.fetchHistory('s1', 48, { suppressAuthCallback: true }),
    (err) => err.status === 401
  )
  assert.equal(authCalled, 0)

  await assert.rejects(
    () => client.fetchHistory('s1', 48),
    (err) => err.status === 401
  )
  assert.equal(authCalled, 1)
})

test('buildCarrierHistoryStrips creates right-aligned 16-block ping & loss strips honoring 3-state semantics', () => {
  const buildCarrierHistoryStrips = req('buildCarrierHistoryStrips')
  const rows = buildCarrierHistoryStrips(
    {
      ping_ct: 150,
      loss_ct: 0,
      ping_cu: 350,
      loss_cu: 5,
      ping_cm: 677,
      loss_cm: 25,
      ping_bd: false,
      loss_bd: false,
      ping: [
        { ct: 35, cu: 151, cm: 351 },
        { ct: 150, cu: 350, cm: 677 },
        { ct: 149, cu: 201, cm: null }
      ],
      loss: [
        { ct: 0, cu: 0, cm: 12 },
        { ct: 0, cu: 5, cm: 0 },
        { ct: 0, cu: 5, cm: null }
      ]
    },
    { custom_ct_name: '电信', custom_cu_name: '联通', custom_cm_name: '移动' },
    16
  )

  assert.equal(rows.length, 3)
  assert.equal(rows[0].key, 'ct')
  assert.equal(rows[0].pingBlocks.length, 16)
  assert.equal(rows[0].lossBlocks.length, 16)
  assert.equal(rows[0].pingBlocks[12].tier, 'empty')
  assert.equal(rows[0].pingBlocks[13].tier, 'good')
  assert.equal(rows[0].pingBlocks[14].tier, 'good')
  assert.equal(rows[0].pingBlocks[15].tier, 'good')
  assert.equal(rows[1].pingBlocks[13].tier, 'mid')
  assert.equal(rows[1].pingBlocks[14].tier, 'mid')
  assert.equal(rows[1].pingBlocks[15].tier, 'mid')
  assert.equal(rows[1].lossBlocks[15].tier, 'warn')
  assert.equal(rows[2].pingBlocks[13].tier, 'high')
  assert.equal(rows[2].pingBlocks[14].tier, 'high')
  assert.equal(rows[2].pingBlocks[15].tier, 'timeout')
  assert.equal(rows[2].lossBlocks[13].tier, 'bad')
  assert.equal(rows[2].lossBlocks[15].tier, 'timeout')
})

test('buildModalLatencyCapsules summarizes stats and builds 40 vertical capsule entries per carrier', () => {
  const buildModalLatencyCapsules = req('buildModalLatencyCapsules')
  const historyRows = Array.from({ length: 80 }, (_, idx) => ({
    timestamp: 1700000000000 + idx * 10000,
    ping_ct: 40 + (idx % 5),
    loss_ct: 0,
    ping_cu: 165,
    loss_cu: idx === 10 ? 5 : 0,
    ping_cm: 180,
    loss_cm: idx === 79 ? 50 : 0,
    ping_bd: false,
    loss_bd: false
  }))

  const capsules = buildModalLatencyCapsules(
    historyRows,
    { ping_ct: 42, loss_ct: 0, ping_cu: 165, loss_cu: 0, ping_cm: 180, loss_cm: 50 },
    { custom_ct_name: '广东电信', custom_cu_name: '广东联通', custom_cm_name: '广东移动' },
    40
  )

  assert.equal(capsules.length, 3)
  assert.equal(capsules[0].label, '广东电信')
  assert.equal(capsules[0].minMs, 40)
  assert.equal(capsules[0].maxMs, 44)
  assert.equal(capsules[0].capsules.length, 40)
  assert.equal(capsules[0].capsules.every((c) => c.tier === 'ok'), true)
  assert.equal(capsules[1].capsules.some((c) => c.tier === 'warn'), true)
  assert.equal(capsules[2].capsules[39].tier, 'bad')
})

test('formatRegionLabel maps common ISO codes to localized zh/en names', () => {
  const formatRegionLabel = req('formatRegionLabel')
  assert.equal(formatRegionLabel('CN', 'zh'), '中国')
  assert.equal(formatRegionLabel('US', 'zh'), '美国')
  assert.equal(formatRegionLabel('TW', 'zh'), '中国台湾')
  assert.equal(formatRegionLabel('JP', 'en'), 'Japan')
  assert.equal(formatRegionLabel('xx', 'zh'), 'XX')
  assert.equal(formatRegionLabel('', 'zh'), '--')
})

test('resolveLatencyHours clamps sub-hour windows to 1h while keeping >=1h windows', () => {
  const resolveLatencyHours = req('resolveLatencyHours')
  assert.equal(resolveLatencyHours(0.167), 1)
  assert.equal(resolveLatencyHours(0.5), 1)
  assert.equal(resolveLatencyHours(1), 1)
  assert.equal(resolveLatencyHours(6), 6)
  assert.equal(resolveLatencyHours(24), 24)
  assert.equal(resolveLatencyHours(168), 168)
  assert.equal(resolveLatencyHours(0), 1)
  assert.equal(resolveLatencyHours(Number.NaN), 1)
  assert.equal(resolveLatencyHours(undefined), 1)
})
