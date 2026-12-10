import test from 'node:test'
import assert from 'node:assert/strict'

let mod = null
try {
  mod = await import('../src/utils/ws.js')
} catch {
  mod = null
}

const getMgr = () => {
  assert.ok(mod && typeof mod.LiveSocketManager === 'function', 'Missing implementation: ws.LiveSocketManager')
  return mod.LiveSocketManager
}

function createFakeEnv(sameHost = true) {
  const sockets = []
  const listeners = {}
  const timeouts = []
  let nowMs = 1_000_000

  class FakeWebSocket {
    constructor(url) {
      this.url = url
      this.readyState = 0
      this.sent = []
      this.closed = false
      sockets.push(this)
    }
    send(msg) {
      this.sent.push(JSON.parse(msg))
    }
    close() {
      this.readyState = 3
      this.closed = true
      if (this.onclose) this.onclose({ code: 1000 })
    }
    open() {
      this.readyState = 1
      if (this.onopen) this.onopen()
    }
    triggerMessage(obj) {
      if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) })
    }
    drop() {
      this.readyState = 3
      if (this.onclose) this.onclose({ code: 1006 })
    }
  }

  const fakeDocument = {
    visibilityState: 'visible',
    addEventListener(evt, fn) {
      listeners[evt] = listeners[evt] || []
      listeners[evt].push(fn)
    },
    removeEventListener(evt, fn) {
      listeners[evt] = (listeners[evt] || []).filter((f) => f !== fn)
    },
    emitVisibility(state) {
      this.visibilityState = state
      for (const fn of listeners.visibilitychange || []) fn()
    }
  }

  const fakeTimers = {
    setTimeout(fn, ms) {
      const entry = { id: timeouts.length + 1, fn, ms, cleared: false }
      timeouts.push(entry)
      return entry.id
    },
    clearTimeout(id) {
      const item = timeouts.find((t) => t.id === id)
      if (item) item.cleared = true
    }
  }

  return {
    sockets,
    timeouts,
    FakeWebSocket,
    fakeDocument,
    fakeTimers,
    getNow: () => nowMs,
    advanceNow: (ms) => { nowMs += ms },
    originHost: sameHost ? 'status.example.com' : 'pages.example.com'
  }
}

test('Dashboard subscribes all with scoped ids per apiBase, omitting token on same-host', () => {
  const LiveSocketManager = getMgr()
  const env = createFakeEnv(true)
  const received = []

  const mgr = new LiveSocketManager({
    mode: 'all',
    targets: [{ baseUrl: 'https://status.example.com', ids: ['s1', 's2'] }],
    getJwt: () => 'jwt-abc',
    locationHost: env.originHost,
    WebSocketImpl: env.FakeWebSocket,
    documentImpl: env.fakeDocument,
    timers: env.fakeTimers,
    onUpdates: (u) => received.push(u)
  })

  mgr.start()
  assert.equal(env.sockets.length, 1)
  assert.equal(env.sockets[0].url, 'wss://status.example.com/api/ws?subscribe=all')
  env.sockets[0].open()
  assert.deepEqual(env.sockets[0].sent, [{ type: 'subscribe', scope: 'all', ids: ['s1', 's2'] }])

  env.sockets[0].triggerMessage({
    type: 'batchUpdate',
    updates: [{ serverId: 's1', samples: [{ ts: 100, data: { cpu: 42 } }] }]
  })
  assert.equal(received.length, 1)
  mgr.destroy()
})

test('Detail mode uses subscribe=<id>, appends token cross-origin, and does not send ids', () => {
  const LiveSocketManager = getMgr()
  const env = createFakeEnv(false)

  const mgr = new LiveSocketManager({
    mode: 'single',
    targets: [{ baseUrl: 'https://worker.example.com', serverId: 'srv-99' }],
    getJwt: () => 'jwt-xyz',
    locationHost: env.originHost,
    WebSocketImpl: env.FakeWebSocket,
    documentImpl: env.fakeDocument,
    timers: env.fakeTimers
  })

  mgr.start()
  assert.equal(env.sockets[0].url, 'wss://worker.example.com/api/ws?subscribe=srv-99&token=jwt-xyz')
  env.sockets[0].open()
  assert.deepEqual(env.sockets[0].sent, [])
  mgr.destroy()
})

test('Visibility hidden closes WS and visible triggers refresh callback before reconnect', async () => {
  const LiveSocketManager = getMgr()
  const env = createFakeEnv(true)
  let refreshCount = 0

  const mgr = new LiveSocketManager({
    mode: 'all',
    targets: [{ baseUrl: 'https://status.example.com', ids: ['s1'] }],
    locationHost: env.originHost,
    WebSocketImpl: env.FakeWebSocket,
    documentImpl: env.fakeDocument,
    timers: env.fakeTimers,
    onVisibleRefresh: async () => { refreshCount += 1 }
  })

  mgr.start()
  env.sockets[0].open()
  env.fakeDocument.emitVisibility('hidden')
  assert.equal(env.sockets[0].closed, true)

  env.fakeDocument.emitVisibility('visible')
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(refreshCount, 1)
  assert.equal(env.sockets.length, 2)
  mgr.destroy()
})

test('Reconnect uses exponential backoff capped at max attempts and honors timeoutMinutes', () => {
  const LiveSocketManager = getMgr()
  const env = createFakeEnv(true)
  let timedOut = false

  const mgr = new LiveSocketManager({
    mode: 'all',
    targets: [{ baseUrl: 'https://status.example.com', ids: ['s1'] }],
    locationHost: env.originHost,
    WebSocketImpl: env.FakeWebSocket,
    documentImpl: env.fakeDocument,
    timers: env.fakeTimers,
    timeoutMinutes: 1,
    maxReconnectAttempts: 2,
    onTimeout: () => { timedOut = true }
  })

  mgr.start()
  env.sockets[0].open()
  env.sockets[0].drop()
  // Backoff scheduled (e.g. 2000ms)
  const retry1 = env.timeouts.find((t) => !t.cleared && t.ms >= 1000 && t.ms < 60000)
  assert.ok(retry1)
  retry1.fn()
  env.sockets[1].drop()
  const retry2 = env.timeouts.filter((t) => !t.cleared && t.ms < 60000).pop()
  assert.ok(retry2.ms > retry1.ms)
  retry2.fn()
  env.sockets[2].drop()
  // Exceeded maxReconnectAttempts=2 => no 4th socket scheduled
  const activeRetries = env.timeouts.filter((t) => !t.cleared && t.ms < 60000 && t !== retry1 && t !== retry2)
  assert.equal(activeRetries.length, 0)

  // Timeout timer stops WS and does not silently reconnect
  const timeoutTimer = env.timeouts.find((t) => t.ms === 60000 && !t.cleared)
  assert.ok(timeoutTimer)
  timeoutTimer.fn()
  assert.equal(timedOut, true)
  mgr.destroy()
})
