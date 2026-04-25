import { app } from 'electron'
import { join } from 'path'
import { createHash } from 'crypto'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { StorageManager } from './StorageManager'

export interface LyricResult {
  source: 'lrclib' | 'netease' | 'cache' | 'manual'
  lrcText: string
  artist: string
  title: string
}

/**
 * LyricService
 * 三级歌词获取策略：
 * 1. lrclib.net（首选，开放 API）
 * 2. 网易云音乐 API（备用，需本地部署 NeteaseCloudMusicApi）
 * 3. 手动导入（最终降级）
 */
export class LyricService {
  private cacheDir = StorageManager.lyricsCachePath
  private neteaseApiBase = 'http://localhost:3000'

  async fetch(artist: string, title: string): Promise<LyricResult | null> {
    const cacheKey = this.getCacheKey(artist, title)
    const cachePath = join(this.cacheDir, `${cacheKey}.lrc`)

    // ① 本地缓存
    if (existsSync(cachePath)) {
      const lrcText = readFileSync(cachePath, 'utf-8')
      return { source: 'cache', lrcText, artist, title }
    }

    // ② lrclib.net
    const lrclibResult = await this.fetchFromLrclib(artist, title)
    if (lrclibResult) {
      this.saveCache(cachePath, lrclibResult.lrcText)
      return lrclibResult
    }

    // ③ 网易云 API
    const neteaseResult = await this.fetchFromNetease(artist, title)
    if (neteaseResult) {
      this.saveCache(cachePath, neteaseResult.lrcText)
      return neteaseResult
    }

    return null
  }

  async importFromFile(filePath: string): Promise<LyricResult | null> {
    try {
      const lrcText = readFileSync(filePath, 'utf-8')
      return { source: 'manual', lrcText, artist: '', title: '' }
    } catch (e) {
      console.error('[LyricService] importFromFile failed:', e)
      return null
    }
  }

  private async fetchFromLrclib(artist: string, title: string): Promise<LyricResult | null> {
    try {
      const url = `https://lrclib.net/api/get?artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}`
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) return null
      const data = await res.json() as { syncedLyrics?: string; plainLyrics?: string }
      const lrcText = data.syncedLyrics || data.plainLyrics
      if (!lrcText) return null
      return { source: 'lrclib', lrcText, artist, title }
    } catch (e) {
      console.log('[LyricService] lrclib.net failed:', e)
      return null
    }
  }

  private async fetchFromNetease(artist: string, title: string): Promise<LyricResult | null> {
    try {
      // Step 1: 搜索歌曲获取 ID
      const searchUrl = `${this.neteaseApiBase}/search?keywords=${encodeURIComponent(`${title} ${artist}`)}&limit=1`
      const searchRes = await fetch(searchUrl, { signal: AbortSignal.timeout(5000) })
      if (!searchRes.ok) return null
      const searchData = await searchRes.json() as { result?: { songs?: Array<{ id: number }> } }
      const songId = searchData.result?.songs?.[0]?.id
      if (!songId) return null

      // Step 2: 获取歌词
      const lyricUrl = `${this.neteaseApiBase}/lyric?id=${songId}`
      const lyricRes = await fetch(lyricUrl, { signal: AbortSignal.timeout(5000) })
      if (!lyricRes.ok) return null
      const lyricData = await lyricRes.json() as { lrc?: { lyric?: string } }
      const lrcText = lyricData.lrc?.lyric
      if (!lrcText) return null
      return { source: 'netease', lrcText, artist, title }
    } catch (e) {
      console.log('[LyricService] Netease API failed:', e)
      return null
    }
  }

  private getCacheKey(artist: string, title: string): string {
    return createHash('md5').update(`${artist}||${title}`.toLowerCase()).digest('hex')
  }

  private saveCache(path: string, content: string): void {
    try {
      writeFileSync(path, content, 'utf-8')
    } catch (e) {
      console.error('[LyricService] saveCache failed:', e)
    }
  }
}
