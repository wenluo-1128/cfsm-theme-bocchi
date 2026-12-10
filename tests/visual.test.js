import test from 'node:test'
import assert from 'node:assert/strict'

let mod = null
try {
  mod = await import('../src/utils/visual.js')
} catch {
  mod = null
}

const req = (name) => {
  assert.ok(mod && typeof mod[name] === 'function', `Missing implementation: visual.${name}`)
  return mod[name]
}

test('gaugeDash computes circumference, dasharray, and clamped dashoffset', () => {
  const gaugeDash = req('gaugeDash')
  const r = 26
  const c = 2 * Math.PI * r

  const g50 = gaugeDash(50, r)
  assert.ok(Math.abs(g50.circumference - c) < 1e-6)
  assert.ok(Math.abs(g50.dasharray - c) < 1e-6)
  assert.ok(Math.abs(g50.dashoffset - c * 0.5) < 1e-6)

  const gNeg = gaugeDash(-15, r)
  assert.ok(Math.abs(gNeg.dashoffset - c) < 1e-6)

  const gNan = gaugeDash(NaN, r)
  assert.ok(Math.abs(gNan.dashoffset - c) < 1e-6)

  const gUndef = gaugeDash(undefined, r)
  assert.ok(Math.abs(gUndef.dashoffset - c) < 1e-6)

  const gOver = gaugeDash(140, r)
  assert.ok(Math.abs(gOver.dashoffset - 0) < 1e-6)
})

test('gaugeLevel classifies load thresholds and invalid values safely', () => {
  const gaugeLevel = req('gaugeLevel')
  assert.equal(gaugeLevel(0), 'ok')
  assert.equal(gaugeLevel(49.99), 'ok')
  assert.equal(gaugeLevel(50), 'warn')
  assert.equal(gaugeLevel(79.99), 'warn')
  assert.equal(gaugeLevel(80), 'hot')
  assert.equal(gaugeLevel(100), 'hot')
  assert.equal(gaugeLevel(NaN), 'ok')
  assert.equal(gaugeLevel(undefined), 'ok')
})

test('moodStickerKey maps mood IDs and falls back to shredding', () => {
  const moodStickerKey = req('moodStickerKey')
  assert.equal(moodStickerKey('shredding'), 'shredding')
  assert.equal(moodStickerKey('nervous'), 'nervous')
  assert.equal(moodStickerKey('meltdown'), 'meltdown')
  assert.equal(moodStickerKey('mango-box'), 'mango')
  assert.equal(moodStickerKey('unknown-state'), 'shredding')
  assert.equal(moodStickerKey(null), 'shredding')
})

test('buildMeterBlocks builds segmented blocks clamping invalid values', () => {
  const buildMeterBlocks = req('buildMeterBlocks')
  const zero = buildMeterBlocks(0, 18)
  assert.equal(zero.length, 18)
  assert.equal(zero.every((b) => b.filled === false), true)

  const tiny = buildMeterBlocks(0.68, 18)
  assert.equal(tiny.filter((b) => b.filled).length, 1)

  const mid = buildMeterBlocks(50, 18)
  assert.equal(mid.filter((b) => b.filled).length, 9)

  const over = buildMeterBlocks(130, 18)
  assert.equal(over.filter((b) => b.filled).length, 18)

  const bad = buildMeterBlocks(NaN, 18)
  assert.equal(bad.filter((b) => b.filled).length, 0)
})

test('buildSpeedSparklinePath generates valid SVG polyline points without NaN', () => {
  const buildSpeedSparklinePath = req('buildSpeedSparklinePath')
  assert.equal(buildSpeedSparklinePath([], 120, 24), '')
  const single = buildSpeedSparklinePath([512], 120, 24)
  assert.ok(single.includes(','))
  assert.equal(single.includes('NaN'), false)

  const flat = buildSpeedSparklinePath([0, 0, 0], 120, 24)
  assert.equal(flat.split(' ').length, 3)
  assert.equal(flat.includes('NaN'), false)

  const wave = buildSpeedSparklinePath([100, 400, 200, 800], 120, 24)
  assert.equal(wave.split(' ').length, 4)
  assert.equal(wave.includes('NaN'), false)
})
