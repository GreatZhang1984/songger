import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import LrcParser from 'lrc-parser'

export interface LyricWord {
  text: string
  startTime: number
  endTime: number
}

export interface LyricLine {
  words: LyricWord[]
  startTime: number
  endTime: number
}

export const useLyricsStore = defineStore('lyrics', () => {
  const rawLrc = ref('')
  const parsedLines = ref<LyricLine[]>([])
  const currentTimeMs = ref(0)
  const offsetMs = ref(0)
  const isLoading = ref(false)
  const source = ref<'lrclib' | 'netease' | 'cache' | 'manual' | ''>('')

  // 当前行索引（二分查找，O(log n)）
  const currentLineIndex = computed(() => {
    const t = currentTimeMs.value + offsetMs.value
    let left = 0
    let right = parsedLines.value.length - 1
    let result = 0
    while (left <= right) {
      const mid = Math.floor((left + right) / 2)
      if (parsedLines.value[mid].startTime <= t) {
        result = mid
        left = mid + 1
      } else {
        right = mid - 1
      }
    }
    return result
  })

  function parseLrc(lrcText: string) {
    try {
      const parsed = LrcParser(lrcText)
      const scripts = parsed.scripts || []
      const lines: LyricLine[] = []

      for (let i = 0; i < scripts.length; i++) {
        const s = scripts[i]
        const nextStart = i < scripts.length - 1 ? scripts[i + 1].start * 1000 : (s.start * 1000 + 5000)
        const lineStart = s.start * 1000
        const lineEnd = (s.end || nextStart)

        // 将一行文本拆分为逐字（简化：按字符均分时间）
        const chars = s.text.split('')
        const duration = lineEnd - lineStart
        const charDuration = chars.length > 0 ? duration / chars.length : duration

        const words: LyricWord[] = chars.map((ch: string, idx: number) => ({
          text: ch,
          startTime: lineStart + idx * charDuration,
          endTime: lineStart + (idx + 1) * charDuration
        }))

        lines.push({
          words,
          startTime: lineStart,
          endTime: lineEnd
        })
      }

      parsedLines.value = lines
      rawLrc.value = lrcText
    } catch (e) {
      console.error('[lyricsStore] LRC parse failed:', e)
      // 降级：按纯文本显示
      parsedLines.value = lrcText.split('\n').filter(Boolean).map((line, i) => ({
        words: [{ text: line, startTime: i * 3000, endTime: (i + 1) * 3000 }],
        startTime: i * 3000,
        endTime: (i + 1) * 3000
      }))
    }
  }

  async function fetchLyric(artist: string, title: string) {
    isLoading.value = true
    try {
      const result = await window.electronAPI.fetchLyric(artist, title)
      if (result && result.lrcText) {
        source.value = result.source
        parseLrc(result.lrcText)
        return true
      }
      return false
    } finally {
      isLoading.value = false
    }
  }

  async function importLyric(filePath: string) {
    isLoading.value = true
    try {
      const result = await window.electronAPI.importLyric(filePath)
      if (result && result.lrcText) {
        source.value = 'manual'
        parseLrc(result.lrcText)
        return true
      }
      return false
    } finally {
      isLoading.value = false
    }
  }

  function clear() {
    rawLrc.value = ''
    parsedLines.value = []
    currentTimeMs.value = 0
    source.value = ''
  }

  return {
    rawLrc, parsedLines, currentTimeMs, offsetMs, isLoading, source, currentLineIndex,
    parseLrc, fetchLyric, importLyric, clear
  }
})
