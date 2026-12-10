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
