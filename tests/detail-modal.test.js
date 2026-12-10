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
      ping_cu: 72.4,
      loss_cu: 1.5,
      ping_cm: 185,
      loss_cm: null,
      ping_bd: null,
      loss_bd: null,
      ping_node_1: false,
      loss_node_1: false,
      ping_node_2: 34,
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
  assert.equal(matrix[1].tier, 'mid')
  assert.equal(matrix[1].loss.text, '1.5%')

  assert.equal(matrix[2].key, 'cm')
  assert.equal(matrix[2].tier, 'high')
  assert.equal(matrix[2].loss.timeout, true)

  assert.equal(matrix[3].key, 'bd')
  assert.equal(matrix[3].tier, 'timeout')
  assert.equal(matrix[3].ping.timeout, true)

  assert.equal(matrix[4].key, 'node_2')
  assert.equal(matrix[4].label, 'Tokyo')
  assert.equal(matrix[4].color, '#22c55e')
  assert.equal(matrix[4].tier, 'good')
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
