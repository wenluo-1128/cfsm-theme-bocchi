<script setup>
import { reactive, ref } from 'vue'
import { appState, saveThemeOptionsRemote } from '../composables/useAppState.js'

const props = defineProps({
  t: { type: Object, required: true }
})

const emit = defineEmits(['close'])

const draft = reactive({ ...appState.themeOptions })
const saving = ref(false)
const feedback = ref('')

async function onSave() {
  saving.value = true
  feedback.value = ''
  try {
    const remoteSaved = await saveThemeOptionsRemote(draft)
    feedback.value = remoteSaved ? props.t.settingsSaved : props.t.settingsLoginHint
  } catch (e) {
    feedback.value = e?.message || 'Save failed'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div class="modal-card glass">
      <h3 class="modal-title">{{ t.settingsTitle }}</h3>
      <p class="modal-desc">{{ t.settingsLoginHint }}</p>

      <div style="display: flex; flex-direction: column; gap: 12px; margin-bottom: 16px; font-size: 0.86rem">
        <div style="display: flex; justify-content: space-between; align-items: center">
          <span>{{ t.settingsLayout }}</span>
          <div class="segmented">
            <button type="button" class="chip-btn" :class="{ active: draft.layout === 'cards' }" @click="draft.layout = 'cards'">{{ t.cardView }}</button>
            <button type="button" class="chip-btn" :class="{ active: draft.layout === 'table' }" @click="draft.layout = 'table'">{{ t.tableView }}</button>
          </div>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center">
          <span>{{ t.settingsDensity }}</span>
          <div class="segmented">
            <button type="button" class="chip-btn" :class="{ active: draft.density === 'comfy' }" @click="draft.density = 'comfy'">{{ t.settingsComfy }}</button>
            <button type="button" class="chip-btn" :class="{ active: draft.density === 'compact' }" @click="draft.density = 'compact'">{{ t.settingsCompact }}</button>
          </div>
        </div>

        <label style="display: flex; justify-content: space-between; align-items: center; cursor: pointer">
          <span>{{ t.settingsMascot }}</span>
          <input v-model="draft.showMascot" type="checkbox" />
        </label>

        <label style="display: flex; justify-content: space-between; align-items: center; cursor: pointer">
          <span>{{ t.settingsWobble }}</span>
          <input v-model="draft.enableWobble" type="checkbox" />
        </label>
      </div>

      <p v-if="feedback" style="font-size: 0.8rem; color: #16a34a; margin-bottom: 12px">{{ feedback }}</p>

      <div style="display: flex; justify-content: flex-end; gap: 8px">
        <button type="button" class="pill-btn" @click="emit('close')">{{ t.close }}</button>
        <button type="button" class="primary-btn" :disabled="saving" @click="onSave">
          {{ t.settingsSave }}
        </button>
      </div>
    </div>
  </div>
</template>
