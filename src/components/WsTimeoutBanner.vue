<script setup>
defineProps({
  t: { type: Object, required: true }
})

const emit = defineEmits(['resume'])
</script>

<template>
  <div class="timeout-banner glass">
    <span>{{ t.wsTimeoutHint }}</span>
    <button type="button" class="primary-btn" @click="emit('resume')">{{ t.continueLive }}</button>
  </div>
</template>
