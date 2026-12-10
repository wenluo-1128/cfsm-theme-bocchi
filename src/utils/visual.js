export function gaugeDash(percent, radius = 26) {
  const r = Number(radius) || 26
  const circumference = 2 * Math.PI * r
  const raw = Number(percent)
  const clamped = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0
  const dashoffset = circumference * (1 - clamped / 100)
  return {
    circumference,
    dasharray: circumference,
    dashoffset
  }
}

export function gaugeLevel(percent) {
  const raw = Number(percent)
  if (!Number.isFinite(raw)) return 'ok'
  if (raw >= 80) return 'hot'
  if (raw >= 50) return 'warn'
  return 'ok'
}

export function moodStickerKey(moodId) {
  const map = {
    shredding: 'shredding',
    nervous: 'nervous',
    meltdown: 'meltdown',
    'mango-box': 'mango'
  }
  return map[moodId] || 'shredding'
}

export function buildMeterBlocks(percent, total = 18) {
  const count = Math.max(1, Math.floor(Number(total) || 18))
  const raw = Number(percent)
  const clamped = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0
  let filledCount = Math.round((clamped / 100) * count)
  if (clamped > 0 && filledCount === 0) {
    filledCount = 1
  }
  return Array.from({ length: count }, (_, idx) => ({
    index: idx,
    filled: idx < filledCount
  }))
}

export function buildSpeedSparklinePath(values, width = 120, height = 24) {
  if (!Array.isArray(values) || values.length === 0) return ''
  const clean = values.map((v) => {
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 ? n : 0
  })
  const w = Number(width) > 0 ? Number(width) : 120
  const h = Number(height) > 0 ? Number(height) : 24
  const pad = 2
  const usableH = Math.max(2, h - pad * 2)

  if (clean.length === 1) {
    const y = clean[0] > 0 ? pad + usableH * 0.45 : h - pad
    return `0.0,${y.toFixed(1)} ${w.toFixed(1)},${y.toFixed(1)}`
  }

  const maxV = Math.max(0, ...clean)
  return clean
    .map((v, idx) => {
      const x = (idx / (clean.length - 1)) * w
      const y = maxV <= 0 ? h - pad : h - pad - (v / maxV) * usableH
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}
