import { reactive, computed } from 'vue'
import { getApiBases, sanitizeThemeOptions } from '../utils/config.js'
import { createApiClient } from '../utils/http.js'
import { resolveLanguage } from '../utils/i18n.js'

const DEFAULT_THEME_OPTIONS = {
  layout: 'cards',
  density: 'comfy',
  showMascot: true,
  enableWobble: true
}

export const appState = reactive({
  initialized: false,
  loadingConfig: false,
  configError: '',
  config: null,
  appearanceTheme: 'dark',
  lang: 'zh',
  needsTurnstile: false,
  needsAuth: false,
  isLoggedIn: false,
  settingsOpen: false,
  themeOptions: { ...DEFAULT_THEME_OPTIONS }
})

let apiClients = []
let initPromise = null

export function getClients() {
  if (apiClients.length === 0) {
    const bases = getApiBases()
    apiClients = bases.map((baseUrl) =>
      createApiClient({
        baseUrl,
        onAuthRequired: () => {
          appState.needsAuth = true
          appState.isLoggedIn = false
        },
        onTurnstileRequired: () => {
          appState.needsTurnstile = true
        }
      })
    )
  }
  return apiClients
}

export function applyDocumentTheme(mode) {
  appState.appearanceTheme = mode
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', mode)
  }
}

function resolvePreferredTheme(pref = 'auto') {
  if (pref === 'dark' || pref === 'light') return pref
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'light'
}

export async function initApp() {
  if (appState.initialized) return appState.config
  if (initPromise) return initPromise

  initPromise = (async () => {
    appState.loadingConfig = true
    appState.configError = ''
    try {
      const clients = getClients()
      const primary = clients[0]
      const cfg = await primary.fetchConfig()
      appState.config = cfg
      appState.isLoggedIn = Boolean(primary.getJwt())
      appState.lang = resolveLanguage(cfg?.default_language)
      applyDocumentTheme(resolvePreferredTheme(cfg?.preferred_theme))

      if (cfg?.theme_options && typeof cfg.theme_options === 'object' && !Array.isArray(cfg.theme_options)) {
        appState.themeOptions = sanitizeThemeOptions(cfg.theme_options, DEFAULT_THEME_OPTIONS)
      }

      if (cfg?.turnstile_enabled === true && !primary.getTurnstileVerified()) {
        appState.needsTurnstile = true
      }

      if (cfg?.is_public === false && !primary.getJwt()) {
        appState.needsAuth = true
      }

      appState.initialized = true
      return cfg
    } catch (e) {
      appState.configError = e?.message || 'Failed to load /api/config'
      throw e
    } finally {
      appState.loadingConfig = false
      initPromise = null
    }
  })()

  return initPromise
}

export async function submitTurnstileToken(token) {
  const clients = getClients()
  for (const c of clients) {
    await c.verifyTurnstileToken(token)
  }
  appState.needsTurnstile = false
}

export async function saveThemeOptionsRemote(nextOptions) {
  const clean = {
    layout: nextOptions.layout === 'table' ? 'table' : 'cards',
    density: nextOptions.density === 'compact' ? 'compact' : 'comfy',
    showMascot: Boolean(nextOptions.showMascot),
    enableWobble: Boolean(nextOptions.enableWobble)
  }
  appState.themeOptions = clean
  const primary = getClients()[0]
  if (primary?.getJwt()) {
    await primary.saveThemeOptions(clean)
    return true
  }
  return false
}

export const useLang = () => computed(() => appState.lang)
