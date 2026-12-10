<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { appState } from '../composables/useAppState.js'
import { isValidTurnstileSiteKey } from '../utils/config.js'

const props = defineProps({
  siteKey: { type: String, required: true },
  t: { type: Object, required: true }
})

const emit = defineEmits(['verified'])
const widgetHost = ref(null)
const errorText = ref('')
let widgetId = null
let mounted = true

function loadTurnstileScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'))
  if (window.turnstile) return Promise.resolve(window.turnstile)
  const existing = document.querySelector('script[data-cfsm-turnstile]')
  if (existing) {
    return new Promise((resolve, reject) => {
      if (window.turnstile) {
        resolve(window.turnstile)
        return
      }
      existing.addEventListener('load', () => resolve(window.turnstile), { once: true })
      existing.addEventListener('error', () => reject(new Error('Turnstile script failed')), { once: true })
    })
  }
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.defer = true
    s.setAttribute('data-cfsm-turnstile', '1')
    s.onload = () => resolve(window.turnstile)
    s.onerror = () => reject(new Error('Turnstile script load error'))
    document.head.appendChild(s)
  })
}

onMounted(async () => {
  try {
    if (!isValidTurnstileSiteKey(props.siteKey)) {
      errorText.value = 'Invalid Turnstile site key'
      return
    }
    const ts = await loadTurnstileScript()
    if (!mounted || !ts || !widgetHost.value) return
    widgetId = ts.render(widgetHost.value, {
      sitekey: props.siteKey.trim(),
      theme: appState.appearanceTheme === 'dark' ? 'dark' : 'light',
      callback: (token) => {
        emit('verified', token)
      },
      'error-callback': () => {
        errorText.value = 'Turnstile challenge failed. Please retry.'
      }
    })
  } catch (e) {
    errorText.value = e?.message || 'Turnstile unavailable'
  }
})

onBeforeUnmount(() => {
  mounted = false
  if (widgetId != null && typeof window !== 'undefined' && window.turnstile) {
    try {
      window.turnstile.remove(widgetId)
    } catch {
      // ignore
    }
  }
})
</script>

<template>
  <div class="modal-backdrop">
    <div class="modal-card glass">
      <h3 class="modal-title">{{ t.turnstileTitle }}</h3>
      <p class="modal-desc">{{ t.turnstileDesc }}</p>
      <div ref="widgetHost"></div>
      <p v-if="errorText" style="color: #e11d48; font-size: 0.82rem; margin-top: 10px">{{ errorText }}</p>
    </div>
  </div>
</template>
