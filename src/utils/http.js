const JWT_KEY = 'jwt_token'
const TURNSTILE_VERIFIED_KEY = 'cfsm_turnstile_verified'

export const ALLOWED_HISTORY_HOURS = [0.167, 0.5, 1, 6, 12, 24, 48, 96, 168]

export function createApiClient({
  baseUrl = '',
  locationOrigin = globalThis.location?.origin || '',
  fetchImpl = globalThis.fetch,
  storage = globalThis.localStorage,
  onAuthRequired = null,
  onTurnstileRequired = null
} = {}) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '')
  const cleanLocOrigin = String(locationOrigin || '').replace(/\/+$/, '')
  const requestCredentials = !cleanBase || (cleanLocOrigin && cleanBase === cleanLocOrigin) ? 'same-origin' : 'include'
  let cachedConfig = null
  let configPromise = null

  const getJwt = () => storage?.getItem?.(JWT_KEY) || ''
  const getTurnstileVerified = () => storage?.getItem?.(TURNSTILE_VERIFIED_KEY) || ''

  const buildHeaders = ({ includeAuth = true, includeTurnstile = true, turnstileToken = '', extra = {} } = {}) => {
    const headers = { ...extra }
    const jwt = includeAuth ? getJwt() : ''
    if (jwt) {
      headers.Authorization = `Bearer ${jwt}`
    }
    if (includeTurnstile) {
      if (turnstileToken) {
        headers['X-Turnstile-Token'] = turnstileToken
      } else if (cachedConfig === null || cachedConfig?.turnstile_enabled === true) {
        const verified = getTurnstileVerified()
        if (verified) {
          headers['X-Turnstile-Verified'] = verified
        }
      }
    }
    return headers
  }

  const requestJson = async (path, { method = 'GET', body = null, includeAuth = true, includeTurnstile = true, turnstileToken = '', suppressAuthCallback = false } = {}) => {
    const headers = buildHeaders({
      includeAuth,
      includeTurnstile,
      turnstileToken,
      extra: body != null ? { 'Content-Type': 'application/json' } : {}
    })

    const res = await fetchImpl(`${cleanBase}${path}`, {
      method,
      headers,
      body: body != null ? JSON.stringify(body) : undefined,
      credentials: requestCredentials
    })

    let data = null
    try {
      data = await res.json()
    } catch {
      data = null
    }

    if (res.status === 401) {
      if (!suppressAuthCallback) {
        storage?.removeItem?.(JWT_KEY)
        onAuthRequired?.(data)
      }
      const err = new Error(data?.error || 'Unauthorized')
      err.status = 401
      err.data = data
      throw err
    }

    if (res.status === 403) {
      storage?.removeItem?.(TURNSTILE_VERIFIED_KEY)
      onTurnstileRequired?.(data)
      const err = new Error(data?.error || 'Turnstile verification failed')
      err.status = 403
      err.data = data
      throw err
    }

    if (!res.ok) {
      const err = new Error(data?.error || data?.message || `HTTP ${res.status}`)
      err.status = res.status
      err.data = data
      throw err
    }

    if (data?.turnstile_verified) {
      storage?.setItem?.(TURNSTILE_VERIFIED_KEY, data.turnstile_verified)
    }

    return data
  }

  const fetchConfig = async (force = false) => {
    if (cachedConfig && !force) return cachedConfig
    if (configPromise && !force) return configPromise
    configPromise = requestJson('/api/config', { includeTurnstile: false })
      .then((cfg) => {
        cachedConfig = cfg
        return cfg
      })
      .finally(() => {
        configPromise = null
      })
    return configPromise
  }

  const verifyTurnstileToken = async (token) => {
    if (!token) throw new Error('Missing Turnstile token')
    const data = await requestJson('/api/config', {
      includeTurnstile: true,
      turnstileToken: token
    })
    if (data?.turnstile_verified) {
      storage?.setItem?.(TURNSTILE_VERIFIED_KEY, data.turnstile_verified)
    }
    cachedConfig = data
    return data
  }

  const fetchServers = async () => requestJson('/api/servers')

  const fetchServer = async (id) => {
    const safeId = encodeURIComponent(String(id || ''))
    return requestJson(`/api/server?id=${safeId}`)
  }

  const fetchHistory = async (id, hours = 0.167, { suppressAuthCallback = false } = {}) => {
    const validHours = ALLOWED_HISTORY_HOURS.includes(Number(hours)) ? Number(hours) : 0.167
    const safeId = encodeURIComponent(String(id || ''))
    return requestJson(`/api/history/all?id=${safeId}&hours=${validHours}`, { suppressAuthCallback })
  }

  const saveThemeOptions = async (themeOptions) => {
    if (!themeOptions || typeof themeOptions !== 'object' || Array.isArray(themeOptions)) {
      const err = new Error('invalidThemeOptionsFormat')
      err.status = 400
      throw err
    }
    const res = await requestJson('/api/theme_options', {
      method: 'POST',
      body: { theme_options: themeOptions }
    })
    if (cachedConfig) {
      cachedConfig = { ...cachedConfig, theme_options: res.theme_options || themeOptions }
    }
    return res.theme_options || themeOptions
  }

  return {
    baseUrl: cleanBase,
    getJwt,
    getTurnstileVerified,
    getCachedConfig: () => cachedConfig,
    clearTurnstileVerified: () => storage?.removeItem?.(TURNSTILE_VERIFIED_KEY),
    fetchConfig,
    verifyTurnstileToken,
    fetchServers,
    fetchServer,
    fetchHistory,
    saveThemeOptions
  }
}
