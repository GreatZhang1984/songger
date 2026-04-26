// 渲染进程可用的类型定义（与 electron/core/ConfigManager.ts 保持同步）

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
