import { buildWsUrl } from './config.js'

export class LiveSocketManager {
  constructor({
    mode = 'all',
    targets = [],
    getJwt = () => '',
    locationHost = globalThis.location?.host || '',
    WebSocketImpl = globalThis.WebSocket,
    documentImpl = globalThis.document,
    timers = globalThis,
    timeoutMinutes = 0,
    maxReconnectAttempts = 6,
    baseBackoffMs = 1000,
    maxBackoffMs = 30000,
    onUpdates = null,
    onStatusChange = null,
    onVisibleRefresh = null,
    onTimeout = null
  } = {}) {
    this.mode = mode
    this.targets = targets
    this.getJwt = getJwt
    this.locationHost = locationHost
    this.WebSocketImpl = WebSocketImpl
    this.documentImpl = documentImpl
    this.timers = timers
    this.timeoutMinutes = Number(timeoutMinutes || 0)
    this.maxReconnectAttempts = maxReconnectAttempts
    this.baseBackoffMs = baseBackoffMs
    this.maxBackoffMs = maxBackoffMs
    this.onUpdates = onUpdates
    this.onStatusChange = onStatusChange
    this.onVisibleRefresh = onVisibleRefresh
    this.onTimeout = onTimeout

    this.connections = []
    this.destroyed = false
    this.pausedByVisibility = false
    this.timedOut = false
    this.timeoutTimerId = null
    this._onVisibilityChange = this._handleVisibilityChange.bind(this)
  }

  start() {
    this.destroyed = false
    this.timedOut = false
    this.pausedByVisibility = false
    this.documentImpl?.addEventListener?.('visibilitychange', this._onVisibilityChange)
    this._startSessionTimeout()
    this.connectAll()
  }

  setTargets(targets) {
    this.targets = targets
    if (!this.destroyed && !this.pausedByVisibility && !this.timedOut) {
      this.closeAll()
      this.connectAll()
    }
  }

  setTimeoutMinutes(minutes) {
    this.timeoutMinutes = Number(minutes || 0)
    if (!this.destroyed && !this.timedOut) {
      this._startSessionTimeout()
    }
  }

  continueAfterTimeout() {
    if (this.destroyed) return
    this.timedOut = false
    this._startSessionTimeout()
    this.connectAll()
  }

  _startSessionTimeout() {
    if (this.timeoutTimerId) {
      this.timers.clearTimeout(this.timeoutTimerId)
      this.timeoutTimerId = null
    }
    if (this.timeoutMinutes > 0) {
      this.timeoutTimerId = this.timers.setTimeout(() => {
        this.timedOut = true
        this.closeAll()
        this.onStatusChange?.('timeout')
        this.onTimeout?.()
      }, this.timeoutMinutes * 60_000)
    }
  }

  connectAll() {
    if (this.destroyed || this.pausedByVisibility || this.timedOut || !this.WebSocketImpl) return
    this.closeAll()
    this.onStatusChange?.('connecting')

    for (const target of this.targets) {
      const conn = {
        target,
        ws: null,
        attempts: 0,
        retryTimerId: null
      }
      this.connections.push(conn)
      this._openConnection(conn)
    }
  }

  _openConnection(conn) {
    if (this.destroyed || this.pausedByVisibility || this.timedOut) return
    const jwt = this.getJwt ? this.getJwt() : ''
    const sub = this.mode === 'single' ? conn.target.serverId : 'all'
    const url = buildWsUrl(conn.target.baseUrl, sub, jwt, this.locationHost)
    const ws = new this.WebSocketImpl(url)
    conn.ws = ws

    ws.onopen = () => {
      conn.attempts = 0
      this.onStatusChange?.('connected')
      if (this.mode === 'all') {
        const ids = Array.isArray(conn.target.ids) ? conn.target.ids.slice(0, 500) : []
        if (ids.length > 0) {
          ws.send(JSON.stringify({ type: 'subscribe', scope: 'all', ids }))
        }
      }
    }

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data)
        if (msg?.type === 'batchUpdate' && Array.isArray(msg.updates)) {
          this.onUpdates?.(msg.updates, conn.target.baseUrl)
        }
      } catch {
        // Ignore malformed frames
      }
    }

    ws.onclose = () => {
      if (this.destroyed || this.pausedByVisibility || this.timedOut || conn.manualClose) return
      if (conn.attempts >= this.maxReconnectAttempts) {
        this.onStatusChange?.('disconnected')
        return
      }
      conn.attempts += 1
      const delay = Math.min(this.maxBackoffMs, this.baseBackoffMs * (2 ** conn.attempts))
      this.onStatusChange?.('reconnecting')
      conn.retryTimerId = this.timers.setTimeout(() => {
        conn.retryTimerId = null
        this._openConnection(conn)
      }, delay)
    }

    ws.onerror = () => {
      // Handled by onclose
    }
  }

  _handleVisibilityChange() {
    const state = this.documentImpl?.visibilityState
    if (state === 'hidden') {
      this.pausedByVisibility = true
      this.closeAll()
      this.onStatusChange?.('paused')
    } else if (state === 'visible' && this.pausedByVisibility) {
      this.pausedByVisibility = false
      if (this.destroyed || this.timedOut) return
      Promise.resolve(this.onVisibleRefresh?.())
        .catch(() => {})
        .finally(() => {
          if (!this.destroyed && !this.pausedByVisibility && !this.timedOut) {
            this.connectAll()
          }
        })
    }
  }

  closeAll() {
    for (const conn of this.connections) {
      conn.manualClose = true
      if (conn.retryTimerId) {
        this.timers.clearTimeout(conn.retryTimerId)
        conn.retryTimerId = null
      }
      try {
        conn.ws?.close?.()
      } catch {
        // ignore
      }
    }
    this.connections = []
  }

  destroy() {
    this.destroyed = true
    if (this.timeoutTimerId) {
      this.timers.clearTimeout(this.timeoutTimerId)
      this.timeoutTimerId = null
    }
    this.documentImpl?.removeEventListener?.('visibilitychange', this._onVisibilityChange)
    this.closeAll()
  }
}
