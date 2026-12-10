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
