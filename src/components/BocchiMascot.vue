<script setup>
import { computed, ref } from 'vue'
import { appState } from '../composables/useAppState.js'
import { getBocchiMood } from '../utils/metrics.js'
import avatarUrl from '../assets/bocchi-avatar.webp'

const props = defineProps({
  servers: { type: Array, default: () => [] }
})

const quoteIndex = ref(0)
const bubbleOpen = ref(true)

const EXTRA_QUOTES_ZH = [
  '“只要看着这些在线绿色小灯，社恐就能稍微安心一点……”',
  '“不要戳太多次啦，小孤独会躲回芒果箱里的！”',
  '“今天也在努力练习吉他和看守服务器……大概。”'
]

const EXTRA_QUOTES_EN = [
  '"Seeing all nodes online calms my social anxiety a tiny bit..."',
  '"Please do not poke too many times, or I will hide in the mango box!"',
  '"Practicing guitar riffs while watching server latency..."'
]

const fleetSpeech = computed(() => {
  const isZh = appState.lang === 'zh'
  if (props.servers.length === 0) {
    return isZh ? '正在等待舞台节点连线中……' : 'Waiting for stage nodes...'
  }
  if (quoteIndex.value > 0) {
    const arr = isZh ? EXTRA_QUOTES_ZH : EXTRA_QUOTES_EN
    return arr[(quoteIndex.value - 1) % arr.length]
  }
  const moods = props.servers.map((s) => getBocchiMood(s))
  const worst =
    moods.find((m) => m.id === 'meltdown') ||
    moods.find((m) => m.id === 'mango-box') ||
    moods.find((m) => m.id === 'nervous') ||
    moods[0]
  return isZh ? worst.quoteZh : worst.quoteEn
})

function cycleSpeech() {
  if (!bubbleOpen.value) {
    bubbleOpen.value = true
    return
  }
  quoteIndex.value = (quoteIndex.value + 1) % 4
}
</script>

<template>
  <div v-if="appState.themeOptions.showMascot" class="mascot-float">
    <div v-if="bubbleOpen" class="mascot-bubble glass" @click="bubbleOpen = false">
      {{ fleetSpeech }}
    </div>
    <button type="button" class="mascot-btn" title="Bocchi-chan" @click="cycleSpeech">
      <img :src="avatarUrl" alt="Bocchi Avatar" />
    </button>
  </div>
</template>
