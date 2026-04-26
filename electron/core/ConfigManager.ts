import { join } from 'path'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { StorageManager } from './StorageManager'

export interface SonggerConfig {
  audio: {
    inputDeviceId: number
    outputDeviceId: number
    sampleRate: number
    bufferSize: number
    delayCompensationMs: number
    wasapiExclusive: boolean
  }
  pitch: {
    intensity: number
    scaleType: number
    transpose: number
  }
  ai: {
    gpuEnabled: boolean
    float16: boolean
    maxVramGB: number
  }
  lyric: {
    offsetMs: number
    sourcePriority: ('lrclib' | 'netease' | 'manual')[]
  }
  app: {
    firstRun: boolean
    theme: 'dark' | 'light'
    language: 'zh-CN'
  }
}

const DEFAULT_CONFIG: SonggerConfig = {
  audio: {
    inputDeviceId: -1,
    outputDeviceId: -1,
    sampleRate: 48000,
    bufferSize: 128,
    delayCompensationMs: 0,
    wasapiExclusive: false
  },
  pitch: {
    intensity: 0.5,
    scaleType: 0, // 0=Chromatic
    transpose: 0
  },
  ai: {
    gpuEnabled: true,
    float16: true,
    maxVramGB: 12
  },
  lyric: {
    offsetMs: 0,
    sourcePriority: ['lrclib', 'netease', 'manual']
  },
  app: {
    firstRun: true,
    theme: 'dark',
    language: 'zh-CN'
  }
}

export class ConfigManager {
  private static configPath = join(StorageManager.appDataPath, 'config.json')
  private static config: SonggerConfig = JSON.parse(JSON.stringify(DEFAULT_CONFIG))

  static load(): void {
    if (existsSync(ConfigManager.configPath)) {
      try {
        const raw = readFileSync(ConfigManager.configPath, 'utf-8')
        const parsed = JSON.parse(raw)
        ConfigManager.config = { ...DEFAULT_CONFIG, ...parsed }
      } catch (e) {
        console.error('[ConfigManager] Failed to load config, using defaults.', e)
      }
    }
  }

  static save(): void {
    try {
      writeFileSync(ConfigManager.configPath, JSON.stringify(ConfigManager.config, null, 2), 'utf-8')
    } catch (e) {
      console.error('[ConfigManager] Failed to save config.', e)
    }
  }

  static get<K extends keyof SonggerConfig>(section: K): SonggerConfig[K] {
    return ConfigManager.config[section]
  }

  static getAll(): SonggerConfig {
    return JSON.parse(JSON.stringify(ConfigManager.config))
  }

  static set<K extends keyof SonggerConfig>(section: K, value: SonggerConfig[K]): void {
    ConfigManager.config[section] = value
  }
}
