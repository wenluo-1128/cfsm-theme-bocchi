import test from 'node:test'
import assert from 'node:assert/strict'

let mod = null
try {
  mod = await import('../src/utils/metrics.js')
} catch {
  mod = null
}

const req = (name) => {
  assert.ok(mod && typeof mod[name] === 'function', `Missing implementation: metrics.${name}`)
  return mod[name]
}

test('mergeServerSample merges incremental samples without wiping existing fields', () => {
  const mergeServerSample = req('mergeServerSample')
  const base = {
    id: 'srv-1',
    cpu: 10,
    ram_used: 1000,
    ram_total: 4000,
    disk_used: 12000,
    disk_total: 40000,
    ping_ct: 22,
    gpu_info: [{ id: '0', name: 'RTX', info: 12 }],
    disk: { read_bps: 100, write_bps: 200, read_iops: 1, write_iops: 2, await_ms: 1.1, util: 0.5 }
  }

  // High-frequency sample only carries cpu/ram/net; must preserve disk, ping_ct, gpu_info
  const next1 = mergeServerSample(base, {
    ts: 1700000005000,
    data: { cpu: 33.5, ram_used: 1500, net_in_speed: 2048 }
  })
  assert.equal(next1.cpu, 33.5)
  assert.equal(next1.ram_used, 1500)
  assert.equal(next1.net_in_speed, 2048)
  assert.equal(next1.disk_used, 12000)
  assert.equal(next1.ping_ct, 22)
  assert.equal(next1.disk.read_bps, 100)
  assert.equal(next1.last_updated, 1700000005000)

  // Support payload / metrics fallback and string gpu_info
  const next2 = mergeServerSample(next1, {
    ts: 1700000010000,
    payload: { gpu_info: '[{"id":"0","name":"T4","info":55}]' }
  })
  assert.deepEqual(next2.gpu_info, [{ id: '0', name: 'T4', info: 55 }])

  // Missing disk in sample does not wipe unless explicit null/absent semantics keep prior,
  // and if initial server has no disk, disk stays undefined
  const noDisk = mergeServerSample({ id: 'srv-2' }, { metrics: { cpu: 5 } })
  assert.equal(noDisk.disk, undefined)
})

test('formatPing and formatLoss honor three-state semantics (false / null / 0)', () => {
  const formatPing = req('formatPing')
  const formatLoss = req('formatLoss')

  // false or undefined => hidden (null return)
  assert.equal(formatPing(false), null)
  assert.equal(formatPing(undefined), null)
  assert.equal(formatLoss(false), null)
  assert.equal(formatLoss(undefined), null)

  // null => explicit timeout
  assert.deepEqual(formatPing(null), { text: 'Timeout', timeout: true, value: null })
  assert.deepEqual(formatLoss(null), { text: 'Timeout', timeout: true, value: null })

  // 0 => valid metric, must display!
  assert.deepEqual(formatPing(0), { text: '0 ms', timeout: false, value: 0 })
  assert.deepEqual(formatLoss(0), { text: '0%', timeout: false, value: 0 })
  assert.deepEqual(formatPing(24.6), { text: '24.6 ms', timeout: false, value: 24.6 })
  assert.deepEqual(formatLoss(12.5), { text: '12.5%', timeout: false, value: 12.5 })
})

test('isServerOnline checks 5-minute threshold and respects injected now', () => {
  const isServerOnline = req('isServerOnline')
  const now = 1_700_000_000_000
  assert.equal(isServerOnline({ last_updated: now - 299_999 }, now), true)
  assert.equal(isServerOnline({ last_updated: now - 300_001 }, now), false)
  assert.equal(isServerOnline({ last_updated: 0 }, now), false)
})

test('getBocchiMood maps server health to Bocchi states', () => {
  const getBocchiMood = req('getBocchiMood')
  const now = 1_700_000_000_000
  assert.equal(getBocchiMood({ last_updated: now - 400_000, cpu: 10 }, now).id, 'mango-box')
  assert.equal(getBocchiMood({ last_updated: now - 1000, cpu: 88, ram_used: 100, ram_total: 1000 }, now).id, 'meltdown')
  assert.equal(getBocchiMood({ last_updated: now - 1000, cpu: 20, ram_used: 900, ram_total: 1000 }, now).id, 'meltdown')
  assert.equal(getBocchiMood({ last_updated: now - 1000, cpu: 58, ram_used: 300, ram_total: 1000 }, now).id, 'nervous')
  assert.equal(getBocchiMood({ last_updated: now - 1000, cpu: 12, ram_used: 300, ram_total: 1000 }, now).id, 'shredding')
})

test('formatPrice handles free/unset and currency formatting', () => {
  const formatPrice = req('formatPrice')
  assert.equal(formatPrice('', '¥', 'month'), null)
  assert.equal(formatPrice('0', '¥', 'month').free, true)
  assert.equal(formatPrice('-1', '$', 'year').free, true)
  assert.equal(formatPrice('30.00', '¥', 'month').text, '¥30.00/month')
})

test('formatBytes, formatSpeed, formatMb, and asset icon mapping work deterministically', () => {
  const formatBytes = req('formatBytes')
  const formatSpeed = req('formatSpeed')
  const getOsIconPath = req('getOsIconPath')
  const getFlagPath = req('getFlagPath')

  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(1024 ** 3), '1.00 GB')
  assert.equal(formatSpeed(2048), '2.0 KB/s')
  assert.equal(getOsIconPath('Ubuntu 26.04 LTS'), '/os-icons/os-ubuntu.svg')
  assert.equal(getFlagPath('CN'), '/flags/cn.svg')
  assert.equal(getFlagPath(''), '/flags/xx.svg')
})

test('createThrottleFlusher batches updates to at most once per interval keeping latest per server', () => {
  const createThrottleFlusher = req('createThrottleFlusher')
  let scheduledFn = null
  const flushed = []
  const fakeTimer = {
    setTimeout(fn) {
      scheduledFn = fn
      return 1
    },
    clearTimeout() {}
  }

  const flusher = createThrottleFlusher((batch) => flushed.push(batch), 1000, fakeTimer)
  flusher.push('srv-1', { cpu: 10 })
  flusher.push('srv-1', { cpu: 25 })
  flusher.push('srv-2', { cpu: 50 })

  // Not flushed immediately synchronously or only scheduled once
  assert.equal(flushed.length, 0)
  assert.ok(scheduledFn)
  scheduledFn()
  assert.equal(flushed.length, 1)
  assert.deepEqual(flushed[0], {
    'srv-1': { cpu: 25 },
    'srv-2': { cpu: 50 }
  })
})
