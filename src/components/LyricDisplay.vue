<template>
  <div class="lyric-display" ref="container">
    <div
      v-for="(line, lineIdx) in lyricsStore.parsedLines"
      :key="lineIdx"
      class="lyric-line"
      :class="{ active: isLineActive(lineIdx) }"
      :style="lineIdx === lyricsStore.currentLineIndex ? { transform: `translateY(${scrollOffset}px)` } : {}"
    >
      <span
        v-for="(word, wordIdx) in line.words"
        :key="wordIdx"
        class="word"
        :class="{
          active: isWordActive(word),
          next: isWordNext(word)
        }"
      >
        {{ word.text }}
      </span>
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
const scrollOffset = ref(0)

// 当外部传入 lrcText 时解析
watch(() => props.lrcText, (text) => {
  if (text) lyricsStore.parseLrc(text)
}, { immediate: true })

// 当外部传入 currentTimeMs 时更新
watch(() => props.currentTimeMs, (t) => {
  if (t !== undefined) lyricsStore.currentTimeMs = t
}, { immediate: true })

const activeLine = computed(() => lyricsStore.currentLineIndex)

function isLineActive(lineIdx: number): boolean {
  return lineIdx === activeLine.value
}

function isWordActive(word: { startTime: number; endTime: number }): boolean {
  const t = lyricsStore.currentTimeMs + lyricsStore.offsetMs
  return t >= word.startTime && t < word.endTime
}

function isWordNext(word: { startTime: number }): boolean {
  const t = lyricsStore.currentTimeMs + lyricsStore.offsetMs
  return t < word.startTime && word.startTime - t < 500
}

// 自动滚动：让当前行保持在可视区域中央
watch(activeLine, (idx) => {
  if (!container.value) return
  const lineEls = container.value.querySelectorAll('.lyric-line')
  const activeEl = lineEls[idx] as HTMLElement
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
  gap: 8px;
  padding: 40px 20px;
  overflow-y: auto;
  max-height: 400px;
  mask-image: linear-gradient(to bottom, transparent 0%, black 15%, black 85%, transparent 100%);
  scrollbar-width: none;
}
.lyric-display::-webkit-scrollbar {
  display: none;
}
.lyric-line {
  font-size: 20px;
  line-height: 1.8;
  color: #555;
  transition: all 0.15s ease;
  text-align: center;
  white-space: nowrap;
}
.lyric-line.active {
  font-size: 24px;
  color: #aaa;
}
.word {
  transition: color 0.08s ease;
  display: inline-block;
}
.word.active {
  color: #ff4444;
  font-weight: 600;
  text-shadow: 0 0 12px rgba(255, 68, 68, 0.3);
}
.word.next {
  color: #cc8800;
}
</style>
