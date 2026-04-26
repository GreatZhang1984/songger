<template>
  <div class="lyric-display" ref="container">
    <!-- Previous line (dimmed) -->
    <div v-if="prevLine" class="lyric-line prev">
      <span>{{ prevLine.rawText }}</span>
    </div>

    <!-- Current line with per-word highlight -->
    <div v-if="currentLine" class="lyric-line current">
      <span
        v-for="(word, wordIdx) in currentLine.words"
        :key="wordIdx"
        class="word"
        :style="getWordStyle(word)"
      >
        {{ word.text }}
      </span>
    </div>

    <!-- Next line (dimmed) -->
    <div v-if="nextLine" class="lyric-line next">
      <span>{{ nextLine.rawText }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useLyricsStore } from '@/stores/lyricsStore'

const props = defineProps<{
  lrcText?: string
  currentTimeMs?: number
}>()

const lyricsStore = useLyricsStore()
const container = ref<HTMLElement>()

// When external lrcText is passed, parse it
watch(() => props.lrcText, (text) => {
  if (text) lyricsStore.parseLrc(text)
}, { immediate: true })

// When external currentTimeMs is passed, update store
watch(() => props.currentTimeMs, (t) => {
  if (t !== undefined) lyricsStore.currentTimeMs = t
}, { immediate: true })

const currentIdx = computed(() => lyricsStore.currentLineIndex)

const currentLine = computed(() => {
  const idx = currentIdx.value
  return lyricsStore.parsedLines[idx] || null
})

const prevLine = computed(() => {
  const idx = currentIdx.value
  return idx > 0 ? lyricsStore.parsedLines[idx - 1] : null
})

const nextLine = computed(() => {
  const idx = currentIdx.value
  return idx < lyricsStore.parsedLines.length - 1 ? lyricsStore.parsedLines[idx + 1] : null
})

function getWordStyle(word: { startTime: number; endTime: number }) {
  const t = lyricsStore.currentTimeMs + lyricsStore.offsetMs
  const duration = word.endTime - word.startTime
  if (duration <= 0) return {}

  const progress = Math.max(0, Math.min(1, (t - word.startTime) / duration))

  if (t < word.startTime) {
    // Future word
    return {
      color: `rgba(255, 255, 255, 0.3)`,
      textShadow: 'none'
    }
  } else if (t >= word.endTime) {
    // Past word - fully highlighted with glow fade
    const sinceEnd = t - word.endTime
    const glowOpacity = Math.max(0, 1 - sinceEnd / 800)
    return {
      color: '#fff',
      textShadow: `0 0 ${12 * glowOpacity}px rgba(255, 255, 255, ${0.4 * glowOpacity})`
    }
  } else {
    // Active word - gradient fill effect
    return {
      color: '#ff6b6b',
      textShadow: `0 0 16px rgba(255, 107, 107, ${0.5 + progress * 0.5})`
    }
  }
}

// Auto-scroll to keep current line centered
watch(currentIdx, () => {
  if (!container.value) return
  const lineEls = container.value.querySelectorAll('.lyric-line')
  const activeEl = lineEls[1] as HTMLElement // current is always index 1
  if (activeEl) {
    const containerHeight = container.value.clientHeight
    const lineTop = activeEl.offsetTop
    const lineHeight = activeEl.clientHeight
    const targetScroll = lineTop - containerHeight / 2 + lineHeight / 2
    container.value.scrollTo({ top: targetScroll, behavior: 'smooth' })
  }
})
</script>

<style scoped>
.lyric-display {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 60px 20px;
  overflow-y: auto;
  max-height: 100%;
  mask-image: linear-gradient(
    to bottom,
    transparent 0%,
    black 20%,
    black 80%,
    transparent 100%
  );
  scrollbar-width: none;
  -webkit-mask-image: linear-gradient(
    to bottom,
    transparent 0%,
    black 20%,
    black 80%,
    transparent 100%
  );
}
.lyric-display::-webkit-scrollbar {
  display: none;
}
.lyric-line {
  font-size: 18px;
  line-height: 1.8;
  text-align: center;
  white-space: nowrap;
  transition: all 0.3s ease;
  min-height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 2px;
}
.lyric-line.prev {
  font-size: 16px;
  color: rgba(255, 255, 255, 0.2);
  filter: blur(0.5px);
}
.lyric-line.current {
  font-size: 28px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.9);
  min-height: 52px;
}
.lyric-line.next {
  font-size: 16px;
  color: rgba(255, 255, 255, 0.15);
  filter: blur(1px);
}
.word {
  transition: color 0.08s ease, text-shadow 0.15s ease;
  display: inline-block;
  white-space: pre;
}
</style>
