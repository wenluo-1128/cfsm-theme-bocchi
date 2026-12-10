<script setup>
import { onMounted, ref } from 'vue'
import { appState, initApp, submitTurnstileToken } from './composables/useAppState.js'
import { MESSAGES } from './utils/i18n.js'
import { STICKERS } from './utils/stickers.js'
import TurnstileModal from './components/TurnstileModal.vue'
import ThemeSettingsDrawer from './components/ThemeSettingsDrawer.vue'
import FooterBar from './components/FooterBar.vue'

const refreshNonce = ref(0)

onMounted(async () => {
  try {
    await initApp()
  } catch {
    // Error surfaced via appState.configError
  }
})

async function handleTurnstileSuccess(token) {
  await submitTurnstileToken(token)
  refreshNonce.value += 1
}
</script>

<template>
  <div class="app-shell">
    <main class="container">
      <div v-if="appState.configError" class="timeout-banner glass">
        <span>{{ appState.configError }}</span>
      </div>

      <router-view :refresh-nonce="refreshNonce" />
    </main>

    <FooterBar />

    <TurnstileModal
      v-if="appState.needsTurnstile && appState.config?.turnstile_enabled === true"
      :site-key="appState.config?.turnstile_site_key || ''"
      :t="MESSAGES[appState.lang]"
      @verified="handleTurnstileSuccess"
    />

    <div v-else-if="appState.needsAuth" class="modal-backdrop">
      <div class="modal-card glass" style="text-align: center">
        <img :src="STICKERS.nervous" alt="" style="width: 96px; height: 96px; object-fit: contain; margin-bottom: 8px" />
        <h3 class="modal-title">{{ MESSAGES[appState.lang].authRequiredTitle }}</h3>
        <p class="modal-desc">{{ MESSAGES[appState.lang].authRequiredDesc }}</p>
        <a class="primary-btn" href="/admin#/admin">{{ MESSAGES[appState.lang].goAdminLogin }}</a>
      </div>
    </div>

    <ThemeSettingsDrawer
      v-if="appState.settingsOpen"
      :t="MESSAGES[appState.lang]"
      @close="appState.settingsOpen = false"
    />
  </div>
</template>
