import test from 'node:test'
import assert from 'node:assert/strict'

let mod = null
try {
  mod = await import('../src/utils/http.js')
} catch {
  mod = null
}

const getFactory = () => {
  assert.ok(mod && typeof mod.createApiClient === 'function', 'Missing implementation: http.createApiClient')
  return mod.createApiClient
}

function createFakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null },
    setItem(k, v) { map.set(k, String(v)) },
    removeItem(k) { map.delete(k) }
  }
}

test('Public + Turnstile OFF: caches /api/config once and never sends Turnstile headers', async () => {
  const createApiClient = getFactory()
  const calls = []
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url, headers: init.headers || {} })
    if (url.endsWith('/api/config')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ is_public: true, turnstile_enabled: false, version: '2.8.8' })
      }
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ servers: [{ id: '1', name: 'N1' }], stats: { total: 1, online: 1, offline: 0 }, sysConfig: {} })
    }
  }

  const client = createApiClient({
    baseUrl: 'https://status.example.com',
    fetchImpl: fakeFetch,
    storage: createFakeStorage()
  })

  const cfg1 = await client.fetchConfig()
  const cfg2 = await client.fetchConfig()
  assert.equal(cfg1, cfg2)
  assert.equal(calls.filter((c) => c.url.endsWith('/api/config')).length, 1)

  const srvs = await client.fetchServers()
  assert.equal(srvs.servers.length, 1)
  const srvCall = calls.find((c) => c.url.endsWith('/api/servers'))
  assert.equal(srvCall.headers['X-Turnstile-Token'], undefined)
  assert.equal(srvCall.headers['X-Turnstile-Verified'], undefined)
})

test('Public + Turnstile ON: caches turnstile_verified and clears on 403', async () => {
  const createApiClient = getFactory()
  const storage = createFakeStorage()
  const calls = []
  let rejectVerified = false

  const fakeFetch = async (url, init = {}) => {
    calls.push({ url, headers: init.headers || {} })
    if (url.includes('/api/config')) {
      if (init.headers?.['X-Turnstile-Token'] === 'tok-123') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ is_public: true, turnstile_enabled: true, verified: true, turnstile_verified: 'enc-v1' })
        }
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ is_public: true, turnstile_enabled: true, turnstile_site_key: '0x4AAA', verified: false })
      }
    }
    if (rejectVerified) {
      return { ok: false, status: 403, json: async () => ({ error: 'verificationFailed', code: 403 }) }
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ servers: [], stats: { total: 0, online: 0, offline: 0 }, sysConfig: {} })
    }
  }

  const client = createApiClient({ baseUrl: 'https://status.example.com', fetchImpl: fakeFetch, storage })
  await client.fetchConfig()
  await client.verifyTurnstileToken('tok-123')
  assert.equal(storage.getItem('cfsm_turnstile_verified'), 'enc-v1')

  await client.fetchServers()
  const call2 = calls.find((c) => c.url.endsWith('/api/servers'))
  assert.equal(call2.headers['X-Turnstile-Verified'], 'enc-v1')

  rejectVerified = true
  await assert.rejects(() => client.fetchServers(), (err) => err.status === 403)
  assert.equal(storage.getItem('cfsm_turnstile_verified'), null)
})

test('Private + Turnstile OFF: 401 clears jwt_token without reload loop; valid JWT succeeds', async () => {
  const createApiClient = getFactory()
  const storage = createFakeStorage({ jwt_token: 'expired-jwt' })
  let authRequiredCount = 0

  const fakeFetch = async (url, init = {}) => {
    if (url.endsWith('/api/config')) {
      return { ok: true, status: 200, json: async () => ({ is_public: false, turnstile_enabled: false }) }
    }
    if (init.headers?.Authorization === 'Bearer valid-jwt') {
      return { ok: true, status: 200, json: async () => ({ servers: [{ id: '1' }], stats: {}, sysConfig: {} }) }
    }
    return { ok: false, status: 401, json: async () => ({ error: 'Unauthorized', code: 401 }) }
  }

  const client = createApiClient({
    baseUrl: 'https://status.example.com',
    fetchImpl: fakeFetch,
    storage,
    onAuthRequired: () => { authRequiredCount += 1 }
  })

  await assert.rejects(() => client.fetchServers(), (e) => e.status === 401)
  assert.equal(storage.getItem('jwt_token'), null)
  assert.equal(authRequiredCount, 1)

  storage.setItem('jwt_token', 'valid-jwt')
  const res = await client.fetchServers()
  assert.equal(res.servers.length, 1)
})

test('Private + Turnstile ON: sends both Authorization and X-Turnstile-Verified for theme_options', async () => {
  const createApiClient = getFactory()
  const storage = createFakeStorage({ jwt_token: 'jwt-1', cfsm_turnstile_verified: 'tv-1' })
  let seenHeaders = null

  const fakeFetch = async (url, init = {}) => {
    seenHeaders = init.headers
    return { ok: true, status: 200, json: async () => ({ success: true, theme_options: { layout: 'cards' } }) }
  }

  const client = createApiClient({ baseUrl: 'https://status.example.com', fetchImpl: fakeFetch, storage })
  await assert.rejects(() => client.saveThemeOptions(['bad']), /invalidThemeOptionsFormat|object/i)
  const saved = await client.saveThemeOptions({ layout: 'cards' })
  assert.equal(saved.layout, 'cards')
  assert.equal(seenHeaders.Authorization, 'Bearer jwt-1')
  assert.equal(seenHeaders['X-Turnstile-Verified'], 'tv-1')
})
