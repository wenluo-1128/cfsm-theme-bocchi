export function normalizeBaseUrl(url) {
  const raw = String(url || '').trim()
  if (!raw) return ''
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    if (parsed.username || parsed.password) return ''
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return ''
  }
}

export function getApiBases(docImpl = globalThis.document, locImpl = globalThis.location) {
  const meta = docImpl?.querySelector?.('meta[name="apiBase"]')?.getAttribute?.('content') || ''
  const list = meta
    .split(',')
    .map(normalizeBaseUrl)
    .filter(Boolean)
  if (list.length > 0) return [...new Set(list)]
  const origin = normalizeBaseUrl(locImpl?.origin || '')
  return origin ? [origin] : ['']
}

export function buildWsUrl(
  baseUrl,
  subscribe = 'all',
  jwt = '',
  locHost = globalThis.location?.host || '',
  fallbackOrigin = globalThis.location?.origin || 'http://localhost'
) {
  const base = normalizeBaseUrl(baseUrl) || normalizeBaseUrl(fallbackOrigin)
  if (!base) {
    throw new Error('Invalid WebSocket base URL')
  }
  const wsBase = base.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://')
  const url = new URL(`${wsBase}/api/ws`)
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
    throw new Error('Invalid WebSocket protocol')
  }
  url.searchParams.set('subscribe', String(subscribe || 'all'))
  if (jwt && url.host !== locHost) {
    url.searchParams.set('token', jwt)
  }
  return url.toString()
}

export function sanitizeThemeOptions(raw, defaults = { layout: 'cards', density: 'comfy', showMascot: true, enableWobble: true }) {
  const base = {
    layout: defaults.layout === 'table' ? 'table' : 'cards',
    density: defaults.density === 'compact' ? 'compact' : 'comfy',
    showMascot: Boolean(defaults.showMascot),
    enableWobble: Boolean(defaults.enableWobble)
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  return {
    layout: raw.layout === 'table' ? 'table' : (raw.layout === 'cards' ? 'cards' : base.layout),
    density: raw.density === 'compact' ? 'compact' : (raw.density === 'comfy' ? 'comfy' : base.density),
    showMascot: Object.prototype.hasOwnProperty.call(raw, 'showMascot') ? Boolean(raw.showMascot) : base.showMascot,
    enableWobble: Object.prototype.hasOwnProperty.call(raw, 'enableWobble') ? Boolean(raw.enableWobble) : base.enableWobble
  }
}

export function isValidTurnstileSiteKey(key) {
  return typeof key === 'string' && /^[A-Za-z0-9_-]{6,128}$/.test(key.trim())
}

export function clampApiIndex(raw, total = 1) {
  const maxIdx = Math.max(0, Number(total || 1) - 1)
  const parsed = Number.parseInt(String(raw ?? '0'), 10)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.min(maxIdx, parsed)
}
