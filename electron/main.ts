import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import { join, dirname } from 'path'
import { writeFileSync, mkdirSync, existsSync, readdirSync } from 'fs'
import { StorageManager } from './core/StorageManager'
import { ConfigManager } from './core/ConfigManager'
import { AIProcessManager } from './core/AIProcessManager'
import { LyricService } from './core/LyricService'
import { ProjectManager } from './core/ProjectManager'
import { logger } from './core/Logger'

const isDev = !app.isPackaged

let mainWindow: BrowserWindow | null = null
let aiManager: AIProcessManager | null = null
let lyricService: LyricService | null = null
let projectManager: ProjectManager | null = null

// Audio polling timers
let audioTickTimer: NodeJS.Timeout | null = null
let rmsTimer: NodeJS.Timeout | null = null
let statsTimer: NodeJS.Timeout | null = null

// Audio configuration state (persisted between enumerate / select / start)
let audioConfig = {
  inputDeviceId: -1,
  outputDeviceId: -1,
  sampleRate: 48000,
  bufferSize: 128,
  wasapiExclusive: false,
  pitchIntensity: 0.5,
  pitchScaleType: 0,
  pitchTranspose: 0
}

// AI Cover streaming process
let rvcStreamingProc: ReturnType<typeof import('child_process').spawn> | null = null

// Separation process tracking (for cancel support)
const separationProcs: Map<string, ReturnType<typeof import('child_process').spawn>> = new Map()

function getAiServicesBasePath(): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, 'ai-services')
  }
  // In dev mode, __dirname is dist-electron/, so ../ goes to project root
  return join(__dirname, '../ai-services')
}

/**
 * Find the Python executable with absolute path.
 * On Windows: uses `where.exe` to resolve absolute path.
 * Returns absolute path to avoid PATH issues in Electron spawn.
 */
function findPythonExe(): string {
  const { execSync } = require('child_process')
  if (process.platform === 'win32') {
    for (const cmd of ['py', 'python', 'python3']) {
      try {
        const out = execSync(`where.exe ${cmd}`, { encoding: 'utf-8' }).trim().split('\r\n')[0]
        if (out) return out
      } catch {}
    }
  } else {
    for (const cmd of ['python3', 'python']) {
      try { if (execSync(`which ${cmd}`, { encoding: 'utf-8' }).trim()) return cmd } catch {}
    }
  }
  return process.platform === 'win32' ? 'python' : 'python3'
}

async function waitForPort(port: number, timeoutMs: number = 5000): Promise<boolean> {
  const start = Date.now()
  const net = require('net')
  while (Date.now() - start < timeoutMs) {
    try {
      await new Promise<void>((resolve, reject) => {
        const sock = new net.Socket()
        sock.setTimeout(500)
        sock.once('connect', () => {
          sock.destroy()
          resolve()
        })
        sock.once('error', reject)
        sock.once('timeout', () => {
          sock.destroy()
          reject(new Error('timeout'))
        })
        sock.connect(port, '127.0.0.1')
      })
      return true
    } catch {
      await new Promise(r => setTimeout(r, 200))
    }
  }
  return false
}

async function startRvcStreamingService(): Promise<boolean> {
  if (rvcStreamingProc && !rvcStreamingProc.killed) {
    return true // Already running
  }
  try {
    const { spawn } = require('child_process')
    const basePath = getAiServicesBasePath()
    const scriptPath = join(basePath, 'rvc_streaming_service.py')
    const pythonExe = findPythonExe()

    rvcStreamingProc = spawn(pythonExe, [scriptPath], {
      cwd: basePath,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })

    rvcStreamingProc.stdout?.on('data', (data: Buffer) => {
      console.log('[rvc-stream]', data.toString().trim())
    })
    rvcStreamingProc.stderr?.on('data', (data: Buffer) => {
      console.error('[rvc-stream]', data.toString().trim())
    })

    rvcStreamingProc.on('exit', (code: number | null) => {
      console.log(`[rvc-stream] exited with code ${code}`)
      rvcStreamingProc = null
    })

    // Wait for both ports to be listening
    const ok9999 = await waitForPort(9999, 8000)
    const ok9998 = await waitForPort(9998, 8000)
    if (!ok9999 || !ok9998) {
      logger.error('[main] RVC streaming service ports not ready')
      stopRvcStreamingService()
      return false
    }
    console.log('[main] RVC streaming service ready')
    return true
  } catch (e) {
    logger.error('[main] Failed to start RVC streaming service:', e)
    return false
  }
}

function stopRvcStreamingService(): void {
  if (rvcStreamingProc && !rvcStreamingProc.killed) {
    rvcStreamingProc.kill('SIGTERM')
    setTimeout(() => {
      if (rvcStreamingProc && !rvcStreamingProc.killed) {
        rvcStreamingProc.kill('SIGKILL')
      }
    }, 3000)
  }
  rvcStreamingProc = null
}

function getBridgeDllPath(): string {
  const dllPath = isDev
    ? join(__dirname, '../electron/bridge/build/bin/bridge.dll')
    : join(process.resourcesPath, 'bridge.dll')
  // Add DLL directory to PATH so Windows can find dependencies (e.g. portaudio.dll)
  const dllDir = dirname(dllPath)
  if (process.env.PATH && !process.env.PATH.includes(dllDir)) {
    process.env.PATH = dllDir + ';' + process.env.PATH
  }
  return dllPath
}

function loadBridge() {
  try {
    const koffi = require('koffi')
    const dllPath = getBridgeDllPath()
    return koffi.load(dllPath)
  } catch (e) {
    logger.error('[koffi] Failed to load bridge.dll:', e)
    return null
  }
}

function testBridgeKoffi() {
  const bridge = loadBridge()
  if (!bridge) return false
  try {
    const audio_init = bridge.func('int audio_init(int sampleRate, int bufferSize)')
    const result = audio_init(48000, 128)
    logger.info('[koffi-test] bridge.dll loaded, audio_init returned:', result)
    return true
  } catch (e) {
    logger.error('[koffi-test] Failed to call audio_init:', e)
    return false
  }
}

// Koffi struct definitions (cached)
let koffiDeviceInfoStruct: any = null
function getDeviceInfoStruct() {
  if (!koffiDeviceInfoStruct) {
    const koffi = require('koffi')
    koffiDeviceInfoStruct = koffi.struct('DeviceInfo', {
      id: 'int',
      name: koffi.array('char', 256),
      maxInputChannels: 'int',
      maxOutputChannels: 'int',
      defaultSampleRate: 'double',
      isDefaultInput: 'int',
      isDefaultOutput: 'int'
    })
  }
  return koffiDeviceInfoStruct
}

let koffiAudioStatsStruct: any = null
function getAudioStatsStruct() {
  if (!koffiAudioStatsStruct) {
    const koffi = require('koffi')
    koffiAudioStatsStruct = koffi.struct('AudioStats', {
      xrunCount: 'int',
      inputLatencyMs: 'double',
      outputLatencyMs: 'double',
      totalLatencyMs: 'double',
      bufferSize: 'int',
      sampleRate: 'int'
    })
  }
  return koffiAudioStatsStruct
}

function startAudioPolling() {
  const bridge = loadBridge()
  if (!bridge) return

  // Poll playback position every 16ms (~one frame at 60fps)
  if (!audioTickTimer) {
    const getPos = bridge.func('long long get_playback_position_ms(void)')
    audioTickTimer = setInterval(() => {
      if (!mainWindow) return
      try {
        const pos = getPos()
        mainWindow.webContents.send('audio:tick', pos)
      } catch (e) {
        // Stream may have stopped
      }
    }, 16)
  }

  // Poll RMS levels every 100ms
  if (!rmsTimer) {
    const getRms = bridge.func('void get_rms_levels(float *levels)')
    rmsTimer = setInterval(() => {
      if (!mainWindow) return
      try {
        const buf = Buffer.alloc(4 * 3)
        getRms(buf)
        const levels = [
          buf.readFloatLE(0),
          buf.readFloatLE(4),
          buf.readFloatLE(8)
        ]
        mainWindow.webContents.send('audio:rms-levels', levels)
      } catch (e) {
        // Stream may have stopped
      }
    }, 100)
  }

  // Poll stats every 1000ms
  if (!statsTimer) {
    const AudioStats = getAudioStatsStruct()
    const getStats = bridge.func('void get_audio_stats(AudioStats *out)')
    const koffi = require('koffi')
    statsTimer = setInterval(() => {
      if (!mainWindow) return
      try {
        const buf = Buffer.alloc(koffi.sizeof(AudioStats))
        getStats(buf)
        const decoded = koffi.decode(buf, AudioStats)
        const stats = {
          xrunCount: decoded.xrunCount,
          inputLatencyMs: decoded.inputLatencyMs,
          outputLatencyMs: decoded.outputLatencyMs,
          totalLatencyMs: decoded.totalLatencyMs,
          bufferSize: decoded.bufferSize,
          sampleRate: decoded.sampleRate
        }
        mainWindow.webContents.send('audio:stats', stats)
      } catch (e) {
        // Stream may have stopped
      }
    }, 1000)
  }
}

function stopAudioPolling() {
  if (audioTickTimer) {
    clearInterval(audioTickTimer)
    audioTickTimer = null
  }
  if (rmsTimer) {
    clearInterval(rmsTimer)
    rmsTimer = null
  }
  if (statsTimer) {
    clearInterval(statsTimer)
    statsTimer = null
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(join(__dirname, '../dist/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  StorageManager.ensureDirectories()
  ConfigManager.load()
  aiManager = new AIProcessManager()
  lyricService = new LyricService()
  projectManager = new ProjectManager()
  testBridgeKoffi()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  stopAudioPolling()
  aiManager?.stopAll()
  if (process.platform !== 'darwin') app.quit()
})

// ============================================================
// IPC Handlers
// ============================================================

// --- system:* ---
ipcMain.handle('system:get-config', () => ConfigManager.getAll())
ipcMain.handle('system:set-config', (_event, key: string, value: unknown) => {
  ConfigManager.set(key as any, value)
  ConfigManager.save()
  return true
})
ipcMain.handle('system:get-app-data-path', () => StorageManager.appDataPath)
ipcMain.handle('system:get-logs-path', () => StorageManager.logsPath)

// --- dialog:* ---
ipcMain.handle('dialog:open-file', async (_event, options: { filters?: Electron.FileFilter[], properties?: ('openFile' | 'openDirectory' | 'multiSelections')[] }) => {
  const win = BrowserWindow.getFocusedWindow()
  if (!win) return { canceled: true, filePaths: [] }
  const result = await dialog.showOpenDialog(win, {
    filters: options?.filters,
    properties: options?.properties ?? ['openFile']
  })
  return result
})

// --- audio:* ---
ipcMain.handle('audio:enumerate-devices', async () => {
  try {
    const bridge = loadBridge()
    if (!bridge) return []

    const DeviceInfo = getDeviceInfoStruct()
    const koffi = require('koffi')

    // Use a safe default for enumeration; we'll detect the actual default rate from results
    const audio_init = bridge.func('int audio_init(int sampleRate, int bufferSize)')
    audio_init(48000, 128)

    const audio_enumerate_devices = bridge.func('int audio_enumerate_devices(DeviceInfo *out, int maxCount)')
    const buf = Buffer.alloc(koffi.sizeof(DeviceInfo) * 64)
    const count = audio_enumerate_devices(buf, 64)

    const devices = []
    let defaultOutputRate = 48000
    for (let i = 0; i < count; i++) {
      const offset = koffi.sizeof(DeviceInfo) * i
      const raw = buf.slice(offset, offset + koffi.sizeof(DeviceInfo))
      const decoded = koffi.decode(raw, DeviceInfo)
      const device = {
        id: decoded.id,
        name: decoded.name.replace(/\x00.*/s, ''),
        maxInputChannels: decoded.maxInputChannels,
        maxOutputChannels: decoded.maxOutputChannels,
        defaultSampleRate: decoded.defaultSampleRate,
        isDefaultInput: decoded.isDefaultInput !== 0,
        isDefaultOutput: decoded.isDefaultOutput !== 0
      }
      devices.push(device)
      if (device.isDefaultOutput) {
        defaultOutputRate = Math.round(device.defaultSampleRate)
        logger.info(`[IPC] enumerate-devices: found default output device ${device.id} (${device.name}) rate=${defaultOutputRate}`)
      }
    }

    // If default output device has invalid rate, find first valid output device
    if (defaultOutputRate <= 0) {
      for (const d of devices) {
        if (d.maxOutputChannels > 0 && d.defaultSampleRate > 0) {
          defaultOutputRate = Math.round(d.defaultSampleRate)
          logger.info(`[IPC] enumerate-devices: fallback to device ${d.id} (${d.name}) sampleRate=${defaultOutputRate}`)
          break
        }
      }
    }

    // Update config with detected default rate
    audioConfig.sampleRate = defaultOutputRate || 48000
    logger.info(`[IPC] enumerate-devices: final audioConfig.sampleRate=${audioConfig.sampleRate}`)

    // Clean up: stop stream (engine persists for select-device calls)
    const audio_stop = bridge.func('void audio_stop(void)')
    audio_stop()

    return devices
  } catch (e) {
    logger.error('[IPC] audio:enumerate-devices failed:', e)
    return []
  }
})

ipcMain.handle('audio:select-device', async (_event, type: 'input' | 'output', deviceId: number) => {
  try {
    const bridge = loadBridge()
    if (!bridge) return false

    if (type === 'input') {
      audioConfig.inputDeviceId = deviceId
      const fn = bridge.func('int audio_set_input_device(int deviceId)')
      return fn(deviceId) === 0
    } else {
      audioConfig.outputDeviceId = deviceId
      // Update sample rate to match selected output device if we can determine it
      const fn = bridge.func('int audio_set_output_device(int deviceId)')
      return fn(deviceId) === 0
    }
  } catch (e) {
    logger.error('[IPC] audio:select-device failed:', e)
    return false
  }
})

ipcMain.handle('audio:set-wasapi-exclusive', async (_event, enable: boolean) => {
  audioConfig.wasapiExclusive = enable
  try {
    const bridge = loadBridge()
    if (!bridge) return false
    const fn = bridge.func('void audio_set_wasapi_exclusive(int enable)')
    fn(enable ? 1 : 0)
    return true
  } catch (e) {
    logger.error('[IPC] audio:set-wasapi-exclusive failed:', e)
    return false
  }
})

ipcMain.handle('audio:set-ai-cover-enabled', async (_event, enable: boolean) => {
  try {
    if (enable) {
      const started = await startRvcStreamingService()
      if (!started) {
        logger.error('[IPC] RVC streaming service failed to start')
        return false
      }
    }

    const bridge = loadBridge()
    if (!bridge) return false
    const fn = bridge.func('void set_ai_cover_enabled(int enable)')
    fn(enable ? 1 : 0)

    if (!enable) {
      stopRvcStreamingService()
    }
    return true
  } catch (e) {
    logger.error('[IPC] audio:set-ai-cover-enabled failed:', e)
    return false
  }
})

ipcMain.handle('audio:get-stats', async () => {
  try {
    const bridge = loadBridge()
    if (!bridge) return null
    const AudioStats = getAudioStatsStruct()
    const getStats = bridge.func('void get_audio_stats(AudioStats *out)')
    const koffi = require('koffi')
    const buf = Buffer.alloc(koffi.sizeof(AudioStats))
    getStats(buf)
    const decoded = koffi.decode(buf, AudioStats)
    return {
      xrunCount: decoded.xrunCount,
      inputLatencyMs: decoded.inputLatencyMs,
      outputLatencyMs: decoded.outputLatencyMs,
      totalLatencyMs: decoded.totalLatencyMs,
      bufferSize: decoded.bufferSize,
      sampleRate: decoded.sampleRate
    }
  } catch (e) {
    logger.error('[IPC] audio:get-stats failed:', e)
    return null
  }
})

ipcMain.handle('audio:set-pitch-params', async (_event, intensity: number, scaleType: number, transpose: number) => {
  try {
    audioConfig.pitchIntensity = intensity
    audioConfig.pitchScaleType = scaleType
    audioConfig.pitchTranspose = transpose
    const bridge = loadBridge()
    if (!bridge) return false
    const set_pitch = bridge.func('void set_pitch_correction(float intensity, int scaleType)')
    const set_trans = bridge.func('void set_transpose(int semitones)')
    set_pitch(intensity, scaleType)
    set_trans(transpose)
    return true
  } catch (e) {
    logger.error('[IPC] audio:set-pitch-params failed:', e)
    return false
  }
})

ipcMain.handle('audio:set-track-volume', async (_event, trackId: number, volume: number) => {
  try {
    const bridge = loadBridge()
    if (!bridge) return false
    const fn = bridge.func('void set_track_volume(int trackId, float volume)')
    fn(trackId, volume)
    return true
  } catch (e) {
    logger.error('[IPC] audio:set-track-volume failed:', e)
    return false
  }
})

ipcMain.handle('audio:load-accompaniment', async (_event, wavPath: string) => {
  try {
    logger.info('[IPC] audio:load-accompaniment:', wavPath)
    const bridge = loadBridge()
    if (!bridge) {
      logger.error('[IPC] audio:load-accompaniment failed: bridge not loaded')
      return false
    }
    const fn = bridge.func('void load_accompaniment(const char *wavPath)')
    fn(wavPath)
    return true
  } catch (e) {
    logger.error('[IPC] audio:load-accompaniment failed:', e)
    return false
  }
})

ipcMain.handle('audio:start', async () => {
  try {
    logger.info('[IPC] audio:start called', JSON.stringify(audioConfig))
    const bridge = loadBridge()
    if (!bridge) {
      logger.error('[IPC] audio:start failed: bridge not loaded')
      return false
    }

    // Re-initialize with correct parameters every time
    const audio_init = bridge.func('int audio_init(int sampleRate, int bufferSize)')
    const rc = audio_init(audioConfig.sampleRate, audioConfig.bufferSize)
    if (rc !== 0) {
      logger.error(`[IPC] audio:start audio_init failed with sampleRate=${audioConfig.sampleRate}`)
      return false
    }
    logger.info('[IPC] audio_init OK')

    if (audioConfig.inputDeviceId >= 0) {
      const fn = bridge.func('int audio_set_input_device(int deviceId)')
      fn(audioConfig.inputDeviceId)
      logger.info(`[IPC] audio_set_input_device(${audioConfig.inputDeviceId})`)
    }
    if (audioConfig.outputDeviceId >= 0) {
      const fn = bridge.func('int audio_set_output_device(int deviceId)')
      fn(audioConfig.outputDeviceId)
      logger.info(`[IPC] audio_set_output_device(${audioConfig.outputDeviceId})`)
    }

    const exclusiveFn = bridge.func('void audio_set_wasapi_exclusive(int enable)')
    exclusiveFn(audioConfig.wasapiExclusive ? 1 : 0)

    // Apply current pitch params
    const set_pitch = bridge.func('void set_pitch_correction(float intensity, int scaleType)')
    const set_trans = bridge.func('void set_transpose(int semitones)')
    set_pitch(audioConfig.pitchIntensity, audioConfig.pitchScaleType)
    set_trans(audioConfig.pitchTranspose)
    logger.info(`[IPC] pitch params applied: intensity=${audioConfig.pitchIntensity}, scaleType=${audioConfig.pitchScaleType}, transpose=${audioConfig.pitchTranspose}`)

    const startFn = bridge.func('int audio_start(void)')
    const startRc = startFn()
    logger.info('[IPC] audio_start() returned', startRc)
    if (startRc !== 0) {
      logger.error('[IPC] audio_start failed')
      return false
    }
    startAudioPolling()
    return true
  } catch (e) {
    logger.error('[IPC] audio:start failed:', e)
    return false
  }
})

ipcMain.handle('audio:stop', async () => {
  try {
    const bridge = loadBridge()
    if (!bridge) return false
    const fn = bridge.func('void audio_stop(void)')
    fn()
    stopAudioPolling()
    return true
  } catch (e) {
    logger.error('[IPC] audio:stop failed:', e)
    return false
  }
})

// --- ai:* ---
ipcMain.handle('ai:service-status', async () => aiManager?.getAllStates() ?? { demucs: 'idle', gptsovits: 'idle', rvc: 'idle' })
ipcMain.handle('ai:start-service', async (_event, service: 'demucs' | 'gptsovits' | 'rvc') => {
  return aiManager?.start(service) ?? false
})
ipcMain.handle('ai:stop-service', async (_event, service: 'demucs' | 'gptsovits' | 'rvc') => {
  await aiManager?.stop(service)
  return true
})

// --- audio:convert ---
ipcMain.handle('audio:convert', async (_event, inputPath: string) => {
  try {
    const { spawn } = require('child_process')
    const { join } = require('path')
    const basePath = getAiServicesBasePath()
    const scriptPath = join(basePath, 'audio_converter.py')
    const pythonExe = findPythonExe()

    const outputDir = join(StorageManager.appDataPath, 'converted')
    if (!require('fs').existsSync(outputDir)) {
      require('fs').mkdirSync(outputDir, { recursive: true })
    }

    return new Promise<{ success: boolean; output?: string; error?: string }>((resolve) => {
      const proc = spawn(pythonExe, [scriptPath, inputPath, outputDir], {
        cwd: basePath,
        stdio: ['ignore', 'pipe', 'pipe']
      })

      let stdout = ''
      proc.stdout?.on('data', (data: Buffer) => { stdout += data.toString() })
      proc.stderr?.on('data', (data: Buffer) => {
        logger.error('[audio-converter]', data.toString().trim())
      })

      proc.on('exit', (code: number | null) => {
        if (code === 0 && stdout) {
          try {
            const result = JSON.parse(stdout.trim())
            resolve(result)
          } catch {
            resolve({ success: false, error: '转换输出解析失败' })
          }
        } else {
          resolve({ success: false, error: '音频转换进程异常退出' })
        }
      })
    })
  } catch (e) {
    logger.error('[IPC] audio:convert failed:', e)
    return { success: false, error: '转换服务异常' }
  }
})

// --- ai:separation ---
ipcMain.handle('ai:start-separation', async (_event, projectId: string, inputPath: string, outputDir: string) => {
  try {
    const { spawn } = require('child_process')
    const { join } = require('path')

    const basePath = getAiServicesBasePath()

    const pythonExe = findPythonExe()
    const scriptPath = join(basePath, 'demucs_service.py')

    logger.info('[demucs] Starting separation:', { projectId, inputPath, pythonExe })

    const proc = spawn(pythonExe, [scriptPath, inputPath, outputDir], {
      cwd: basePath,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    // Track process for cancel support
    separationProcs.set(projectId, proc)

    let noVocalsPath = ''
    let vocalsPath = ''
    let hasOutput = false

    proc.stdout?.on('data', (data: Buffer) => {
      const lines = data.toString().split('\n')
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) continue
        hasOutput = true
        try {
          const msg = JSON.parse(trimmed)
          if (msg.type === 'progress') {
            mainWindow?.webContents.send('ai:separation-progress', { projectId, progress: msg.progress })
          } else if (msg.type === 'done') {
            noVocalsPath = msg.no_vocals
            vocalsPath = msg.vocals
            mainWindow?.webContents.send('ai:separation-progress', { projectId, progress: 100, done: true, noVocalsPath, vocalsPath })
          } else if (msg.type === 'error') {
            logger.error('[demucs] Service error:', msg.message)
            mainWindow?.webContents.send('ai:separation-progress', { projectId, progress: 0, error: msg.message })
          }
        } catch {
          // Ignore non-JSON lines
        }
      }
    })

    proc.stderr?.on('data', (data: Buffer) => {
      const text = data.toString().trim()
      logger.error('[demucs] stderr:', text)
      // Also try to parse stderr as JSON (demucs_service.py redirects stderr to stdout)
      try {
        const msg = JSON.parse(text)
        if (msg.type === 'error') {
          mainWindow?.webContents.send('ai:separation-progress', { projectId, progress: 0, error: msg.message })
        }
      } catch {
        // Not JSON, just log
      }
    })

    proc.on('error', (err: Error) => {
      logger.error('[demucs] Spawn error:', err)
      mainWindow?.webContents.send('ai:separation-progress', { projectId, progress: 0, error: `启动失败: ${err.message}` })
    })

    proc.on('exit', (code: number | null) => {
      separationProcs.delete(projectId)
      if (code !== 0 && !hasOutput) {
        logger.error('[demucs] Process exited with code', code, 'and no output')
        mainWindow?.webContents.send('ai:separation-progress', { projectId, progress: 0, error: `进程异常退出 (code ${code})` })
      }
    })

    return true
  } catch (e) {
    logger.error('[IPC] ai:start-separation failed:', e)
    return false
  }
})

// --- lyric:* ---
ipcMain.handle('lyric:fetch', async (_event, artist: string, title: string) => {
  return lyricService?.fetch(artist, title) ?? null
})
ipcMain.handle('lyric:import', async (_event, filePath: string) => {
  return lyricService?.importFromFile(filePath) ?? null
})
ipcMain.handle('lyric:clear-cache', async () => {
  try {
    const cacheDir = StorageManager.lyricsCachePath
    if (existsSync(cacheDir)) {
      const files = readdirSync(cacheDir)
      for (const f of files) {
        try {
          const { unlinkSync } = require('fs')
          unlinkSync(join(cacheDir, f))
        } catch { /* ignore individual file errors */ }
      }
      logger.info(`[IPC] lyric:clear-cache cleared ${files.length} files`)
    }
    return true
  } catch (e) {
    logger.error('[IPC] lyric:clear-cache failed:', e)
    return false
  }
})

// --- voice:* ---
ipcMain.handle('voice:save-recording', async (_event, data: Uint8Array, filename: string) => {
  try {
    const voicesDir = join(StorageManager.appDataPath, 'voices')
    if (!existsSync(voicesDir)) {
      mkdirSync(voicesDir, { recursive: true })
    }
    const filePath = join(voicesDir, filename)
    writeFileSync(filePath, Buffer.from(data))
    return filePath
  } catch (e) {
    logger.error('[IPC] voice:save-recording failed:', e)
    return null
  }
})

ipcMain.handle('voice:list', async () => {
  try {
    const voicesDir = join(StorageManager.appDataPath, 'voices')
    if (!existsSync(voicesDir)) return []
    const files = readdirSync(voicesDir)
    return files.map(f => ({
      id: f,
      name: f.replace(/\.\w+$/, ''),
      path: join(voicesDir, f),
      createdAt: new Date().toISOString()
    }))
  } catch (e) {
    logger.error('[IPC] voice:list failed:', e)
    return []
  }
})

// --- project:* ---
ipcMain.handle('project:create', async (_event, songPath: string) => {
  return projectManager?.createProject(songPath)
})
ipcMain.handle('project:list', async () => {
  return projectManager?.listProjects() ?? []
})
ipcMain.handle('project:get', async (_event, projectId: string) => {
  return projectManager?.getProject(projectId)
})
ipcMain.handle('project:delete', async (_event, projectId: string) => {
  return projectManager?.deleteProject(projectId)
})
ipcMain.handle('project:update', async (_event, projectId: string, patch: Record<string, unknown>) => {
  return projectManager?.updateProject(projectId, patch as any) ?? null
})
ipcMain.handle('project:save-lyric', async (_event, projectId: string, lrcText: string) => {
  return projectManager?.saveLyric(projectId, lrcText) ?? null
})

// --- ai:cancel-separation ---
ipcMain.handle('ai:cancel-separation', async (_event, projectId: string) => {
  const proc = separationProcs.get(projectId)
  if (!proc || proc.killed) {
    separationProcs.delete(projectId)
    return true
  }
  try {
    proc.kill('SIGTERM')
    setTimeout(() => {
      if (!proc.killed) proc.kill('SIGKILL')
    }, 3000)
    separationProcs.delete(projectId)
    mainWindow?.webContents.send('ai:separation-progress', { projectId, progress: 0, error: '已取消' })
    logger.info('[IPC] ai:cancel-separation:', projectId)
    return true
  } catch (e) {
    logger.error('[IPC] ai:cancel-separation failed:', e)
    return false
  }
})

// --- system:check-gpu ---
ipcMain.handle('system:check-gpu', async () => {
  try {
    const { execSync } = require('child_process')
    const output = execSync(
      'nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits',
      { encoding: 'utf-8', timeout: 5000 }
    ).trim()
    if (output) {
      const parts = output.split(',').map((s: string) => s.trim())
      return {
        available: true,
        name: parts[0] || 'NVIDIA GPU',
        totalMB: parseInt(parts[1]) || 0
      }
    }
    return { available: false, name: '', totalMB: 0 }
  } catch {
    logger.info('[IPC] system:check-gpu: nvidia-smi not available, no GPU detected')
    return { available: false, name: '', totalMB: 0 }
  }
})

// --- system:get-vram-usage ---
ipcMain.handle('system:get-vram-usage', async () => {
  try {
    const { execSync } = require('child_process')
    const output = execSync(
      'nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits',
      { encoding: 'utf-8', timeout: 5000 }
    ).trim()
    if (output) {
      const parts = output.split(',').map((s: string) => s.trim())
      return {
        usedMB: parseInt(parts[0]) || 0,
        totalMB: parseInt(parts[1]) || 0
      }
    }
    return { usedMB: 0, totalMB: 0 }
  } catch {
    return { usedMB: 0, totalMB: 0 }
  }
})

// --- voice:delete ---
ipcMain.handle('voice:delete', async (_event, voiceId: string) => {
  try {
    const voicesDir = join(StorageManager.appDataPath, 'voices')
    const filePath = join(voicesDir, voiceId)
    if (existsSync(filePath)) {
      const { unlinkSync } = require('fs')
      unlinkSync(filePath)
      logger.info('[IPC] voice:delete:', voiceId)
    }
    return true
  } catch (e) {
    logger.error('[IPC] voice:delete failed:', e)
    return false
  }
})

// --- model:* ---
import { ModelDownloader, ModelInfo } from './core/ModelDownloader'

const MODEL_LIST: ModelInfo[] = [
  {
    name: 'Demucs (htdemucs)',
    purpose: '人声分离',
    sizeBytes: 1_500_000_000,
    url: '{{mirror}}/demucs/htdemucs.th',
    md5: '',
    installPath: 'demucs/htdemucs.th'
  },
  {
    name: 'GPT-SoVITS 底模',
    purpose: 'AI 代唱/声音克隆',
    sizeBytes: 4_000_000_000,
    url: '{{mirror}}/gpt-sovits/base_model.pth',
    md5: '',
    installPath: 'gpt-sovits/base_model.pth'
  },
  {
    name: 'RVC 底模',
    purpose: 'AI 跟唱',
    sizeBytes: 1_500_000_000,
    url: '{{mirror}}/rvc/base_model.pth',
    md5: '',
    installPath: 'rvc/base_model.pth'
  }
]

let modelDownloader: ModelDownloader | null = null

ipcMain.handle('model:check', async () => {
  if (!modelDownloader) modelDownloader = new ModelDownloader()
  return MODEL_LIST.map(m => ({
    name: m.name,
    purpose: m.purpose,
    sizeBytes: m.sizeBytes,
    installed: modelDownloader!.isModelInstalled(m)
  }))
})

ipcMain.handle('model:start-download', async () => {
  if (!modelDownloader) modelDownloader = new ModelDownloader()
  const missing = MODEL_LIST.filter(m => !modelDownloader!.isModelInstalled(m))
  if (missing.length === 0) {
    mainWindow?.webContents.send('model:download-done')
    return true
  }
  modelDownloader.enqueue(missing)
  try {
    await modelDownloader.startDownload((name, downloaded, total) => {
      mainWindow?.webContents.send('model:download-progress', { name, downloaded, total })
    })
    mainWindow?.webContents.send('model:download-done')
    return true
  } catch (e: any) {
    logger.error('[IPC] model:start-download failed:', e)
    mainWindow?.webContents.send('model:download-error', e.message || '下载失败')
    return false
  }
})

ipcMain.handle('model:cancel-download', async () => {
  modelDownloader?.cancel()
  return true
})
