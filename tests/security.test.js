import test from 'node:test'
import assert from 'node:assert/strict'

const metrics = await import('../src/utils/metrics.js')
const config = await import('../src/utils/config.js')
const { createApiClient } = await import('../src/utils/http.js')

const reqFn = (mod, name) => {
  assert.ok(mod && typeof mod[name] === 'function', `Missing implementation: ${name}`)
  return mod[name]
}

test('mergeServerSample, mergeSamplePair, and mergeDetailAndLive block prototype pollution', () => {
  const maliciousJson = '{"__proto__":{"pollutedProp":true},"constructor":{"prototype":{"pollutedCtor":true}},"prototype":{"x":1},"cpu":42}'
  const parsed = JSON.parse(maliciousJson)

  const m1 = metrics.mergeServerSample({ id: 's1' }, { data: parsed })
  assert.equal(m1.cpu, 42)
  assert.equal({}.pollutedProp, undefined)
  assert.equal({}.pollutedCtor, undefined)
  assert.equal(Object.prototype.hasOwnProperty.call(m1, '__proto__'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(m1, 'constructor'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(m1, 'prototype'), false)

  const m2 = metrics.mergeSamplePair({ ts: 100, data: { ram_used: 512 } }, { ts: 200, data: parsed })
  assert.equal(m2.data.cpu, 42)
  assert.equal(m2.data.ram_used, 512)
  assert.equal({}.pollutedProp, undefined)
  assert.equal(Object.prototype.hasOwnProperty.call(m2.data, '__proto__'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(m2.data, 'constructor'), false)

  const m3 = metrics.mergeDetailAndLive({ id: 's1', last_updated: 100 }, { ...parsed, last_updated: 200 })
  assert.equal(m3.cpu, 42)
  assert.equal({}.pollutedProp, undefined)
  assert.equal(Object.prototype.hasOwnProperty.call(m3, '__proto__'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(m3, 'constructor'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(m3, 'prototype'), false)
})

test('normalizeBaseUrl strictly allows http/https without credentials and strips trailing slashes', () => {
  assert.equal(config.normalizeBaseUrl('https://status.example.com///'), 'https://status.example.com')
  assert.equal(config.normalizeBaseUrl('http://localhost:8787/'), 'http://localhost:8787')
  assert.equal(config.normalizeBaseUrl('javascript:alert(1)'), '')
  assert.equal(config.normalizeBaseUrl('data:text/html,<script>'), '')
  assert.equal(config.normalizeBaseUrl('file:///etc/passwd'), '')
  assert.equal(config.normalizeBaseUrl('https://user:secret@status.example.com'), '')
  assert.equal(config.normalizeBaseUrl('not-a-valid-url'), '')
  assert.equal(config.normalizeBaseUrl(''), '')
})

test('getApiBases filters unsafe meta schemes and falls back cleanly', () => {
  const makeDoc = (content) => ({
    querySelector: () => ({ getAttribute: () => content })
  })

  const filtered = config.getApiBases(
    makeDoc('javascript:alert(1), https://a.example.com/, data:text/plain,foo, https://b.example.com'),
    { origin: 'https://pages.example.com' }
  )
  assert.deepEqual(filtered, ['https://a.example.com', 'https://b.example.com'])

  const fallback = config.getApiBases(
    makeDoc('javascript:alert(1), file:///etc/passwd'),
    { origin: 'https://pages.example.com' }
  )
  assert.deepEqual(fallback, ['https://pages.example.com'])
})

test('buildWsUrl validates protocol and rejects unsafe schemes', () => {
  assert.equal(
    config.buildWsUrl('https://status.example.com/', 'all', '', 'status.example.com'),
    'wss://status.example.com/api/ws?subscribe=all'
  )
  assert.equal(
    config.buildWsUrl('http://localhost:8787', 'all', '', 'localhost:8787'),
    'ws://localhost:8787/api/ws?subscribe=all'
  )
  assert.throws(() => config.buildWsUrl('javascript:alert(1)', 'all', '', 'example.com', ''))
})

test('sanitizeThemeOptions enforces whitelist and rejects unknown or prototype keys', () => {
  const sanitizeThemeOptions = reqFn(config, 'sanitizeThemeOptions')
  const defaults = { layout: 'cards', density: 'comfy', showMascot: true, enableWobble: true }
  const malicious = JSON.parse('{"layout":"table","density":"compact","showMascot":false,"enableWobble":0,"evil":"<script>","__proto__":{"p":1}}')
  const clean = sanitizeThemeOptions(malicious, defaults)
  assert.deepEqual(clean, {
    layout: 'table',
    density: 'compact',
    showMascot: false,
    enableWobble: false
  })
  assert.equal(Object.prototype.hasOwnProperty.call(clean, 'evil'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(clean, '__proto__'), false)
  assert.equal({}.p, undefined)

  assert.deepEqual(sanitizeThemeOptions({ layout: 'hacked', density: 'ultra' }, defaults), defaults)
  assert.deepEqual(sanitizeThemeOptions(null, defaults), defaults)
})

test('isValidTurnstileSiteKey validates site keys strictly', () => {
  const isValidTurnstileSiteKey = reqFn(config, 'isValidTurnstileSiteKey')
  assert.equal(isValidTurnstileSiteKey('0x4AAAAAABcdef_123-XYZ'), true)
  assert.equal(isValidTurnstileSiteKey('1x00000000000000000000AA'), true)
  assert.equal(isValidTurnstileSiteKey(''), false)
  assert.equal(isValidTurnstileSiteKey('abc'), false)
  assert.equal(isValidTurnstileSiteKey('<script>alert(1)</script>'), false)
  assert.equal(isValidTurnstileSiteKey('key with spaces'), false)
  assert.equal(isValidTurnstileSiteKey('key"quoted'), false)
})

test('clampApiIndex safely clamps negative, NaN, and out-of-range indices', () => {
  const clampApiIndex = reqFn(config, 'clampApiIndex')
  assert.equal(clampApiIndex('0', 3), 0)
  assert.equal(clampApiIndex('2', 3), 2)
  assert.equal(clampApiIndex('-5', 3), 0)
  assert.equal(clampApiIndex('99', 3), 2)
  assert.equal(clampApiIndex('abc', 3), 0)
  assert.equal(clampApiIndex(undefined, 3), 0)
  assert.equal(clampApiIndex('1', 0), 0)
})

test('createApiClient uses same-origin credentials for same origin and include only cross-origin', async () => {
  const seenCredentials = []
  const fakeFetch = async (_url, init = {}) => {
    seenCredentials.push(init.credentials)
    return { ok: true, status: 200, json: async () => ({ ok: true }) }
  }

  const sameRelative = createApiClient({
    baseUrl: '',
    locationOrigin: 'https://status.example.com',
    fetchImpl: fakeFetch
  })
  await sameRelative.fetchConfig()

  const sameExplicit = createApiClient({
    baseUrl: 'https://status.example.com/',
    locationOrigin: 'https://status.example.com',
    fetchImpl: fakeFetch
  })
  await sameExplicit.fetchConfig()

  const crossOrigin = createApiClient({
    baseUrl: 'https://worker.example.com',
    locationOrigin: 'https://pages.example.com',
    fetchImpl: fakeFetch
  })
  await crossOrigin.fetchConfig()

  assert.deepEqual(seenCredentials, ['same-origin', 'same-origin', 'include'])
})
