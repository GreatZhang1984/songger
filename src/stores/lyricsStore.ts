import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export interface LyricWord {
  text: string
  startTime: number
  endTime: number
}

export interface LyricLine {
  words: LyricWord[]
  startTime: number
  endTime: number
  rawText: string
}

function timeToMs(timeStr: string): number {
  const parts = timeStr.split(':')
  const min = parseInt(parts[0], 10)
  const sec = parseFloat(parts[1])
  return Math.round(min * 60000 + sec * 1000)
}

function splitIntoWords(text: string): string[] {
  const result: string[] = []
  let current = ''

  for (const ch of text) {
    if (/[\u4e00-\u9fa5\uff00-\uffef\u3000-\u303f]/.test(ch)) {
      if (current.trim()) {
        result.push(current)
        current = ''
      }
      result.push(ch)
    } else if (ch === ' ') {
      if (current.trim()) {
        result.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }

  if (current.trim()) {
    result.push(current)
  }

  return result.length > 0 ? result : [text]
}

/**
 * Parse Enhanced LRC format with per-word timestamps.
 * Format: [mm:ss.xx]<mm:ss.xx>word<mm:ss.xx>word...
 * Falls back to standard LRC (line-level) if no word tags found.
 */
function parseEnhancedLrc(lrcText: string): LyricLine[] {
  const lines = lrcText.split(/\r?\n/)
  const result: LyricLine[] = []

  const enhancedWordRe = /<(\d{2}:\d{2}\.\d{2,3})>/g
  const lineTimeRe = /^\[(\d{2}:\d{2}\.\d{2,3})\]/

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue

    const lineMatch = lineTimeRe.exec(line)
    if (!lineMatch) continue

    const lineStart = timeToMs(lineMatch[1])
    const lineContent = line.slice(lineMatch[0].length)
    const wordMatches = Array.from(lineContent.matchAll(enhancedWordRe))

    if (wordMatches.length > 0) {
      const words: LyricWord[] = []

      for (let j = 0; j < wordMatches.length; j++) {
        const match = wordMatches[j]
        const wordStart = timeToMs(match[1])
        const tagEnd = match.index! + match[0].length
        const nextMatch = wordMatches[j + 1]
        const wordText = nextMatch
          ? lineContent.slice(tagEnd, nextMatch.index)
          : lineContent.slice(tagEnd)
        const wordEnd = nextMatch ? timeToMs(nextMatch[1]) : lineStart + 2000

        words.push({
          text: wordText,
          startTime: wordStart,
          endTime: wordEnd
        })
      }

      const lineEnd = words.length > 0 ? words[words.length - 1].endTime : lineStart + 3000
      result.push({
        words,
        startTime: lineStart,
        endTime: lineEnd,
        rawText: lineContent.replace(enhancedWordRe, '')
      })
    } else {
      result.push({
        words: [],
        startTime: lineStart,
        endTime: 0,
        rawText: lineContent
      })
    }
  }

  for (let i = 0; i < result.length; i++) {
    const line = result[i]
    if (line.words.length === 0) {
      line.endTime = i < result.length - 1 ? result[i + 1].startTime : line.startTime + 5000
      const text = line.rawText.trim()
      if (text.length > 0) {
        const duration = line.endTime - line.startTime
        const segments = splitIntoWords(text)
        const segDuration = segments.length > 0 ? duration / segments.length : duration
        line.words = segments.map((seg, idx) => ({
          text: seg,
          startTime: line.startTime + idx * segDuration,
          endTime: line.startTime + (idx + 1) * segDuration
        }))
        if (line.words.length === 0) {
          line.words = [{ text: ' ', startTime: line.startTime, endTime: line.endTime }]
        }
      } else {
        line.words = [{ text: ' ', startTime: line.startTime, endTime: line.endTime }]
      }
    }
  }

  return result
}

function parsePlainText(text: string): LyricLine[] {
  const lines = text.split(/\r?\n/).filter(Boolean)
  return lines.map((line, i) => {
    const start = i * 4000
    const end = start + 4000
    return {
      words: [{ text: line, startTime: start, endTime: end }],
      startTime: start,
      endTime: end,
      rawText: line
    }
  })
}

export const useLyricsStore = defineStore('lyrics', () => {
  const rawLrc = ref('')
  const parsedLines = ref<LyricLine[]>([])
  const currentTimeMs = ref(0)
  const offsetMs = ref(0)
  const isLoading = ref(false)
  const source = ref<'lrclib' | 'netease' | 'cache' | 'manual' | ''>('')

  // Current line index (binary search, O(log n))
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
      const enhanced = parseEnhancedLrc(lrcText)
      if (enhanced.length > 0) {
        parsedLines.value = enhanced
        rawLrc.value = lrcText
      } else {
        parsedLines.value = parsePlainText(lrcText)
        rawLrc.value = lrcText
      }
    } catch (e) {
      console.error('[lyricsStore] LRC parse failed:', e)
      parsedLines.value = parsePlainText(lrcText)
      rawLrc.value = lrcText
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

  function setOffset(ms: number) {
    offsetMs.value = ms
  }

  function clear() {
    rawLrc.value = ''
    parsedLines.value = []
    currentTimeMs.value = 0
    source.value = ''
  }

  return {
    rawLrc, parsedLines, currentTimeMs, offsetMs, isLoading, source, currentLineIndex,
    parseLrc, fetchLyric, importLyric, setOffset, clear
  }
})
