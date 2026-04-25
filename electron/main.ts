import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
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

function getBridgeDllPath(): string {
  return isDev
    ? join(__dirname, '../electron/bridge/build/bin/Release/bridge.dll')
    : join(process.resourcesPath, 'bridge.dll')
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
    const result = audio_init(44100, 128)
    logger.info('[koffi-test] bridge.dll loaded, audio_init returned:', result)
    return true
  } catch (e) {
    logger.error('[koffi-test] Failed to call audio_init:', e)
    return false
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

// --- audio:* ---
ipcMain.handle('audio:enumerate-devices', async () => {
  try {
    const bridge = loadBridge()
    if (!bridge) return []

    const DeviceInfo = require('koffi').struct('DeviceInfo', {
      id: 'int',
      name: require('koffi').array('char', 256),
      maxInputChannels: 'int',
      maxOutputChannels: 'int',
      defaultSampleRate: 'double',
      isDefaultInput: 'int',
      isDefaultOutput: 'int'
    })

    const audio_init = bridge.func('int audio_init(int sampleRate, int bufferSize)')
    audio_init(44100, 128)

    const audio_enumerate_devices = bridge.func('int audio_enumerate_devices(DeviceInfo *out, int maxCount)')
    const buf = Buffer.alloc(require('koffi').sizeof(DeviceInfo) * 64)
    const count = audio_enumerate_devices(buf, 64)

    const devices = []
    for (let i = 0; i < count; i++) {
      const offset = require('koffi').sizeof(DeviceInfo) * i
      devices.push({
        id: buf.readInt32LE(offset),
        name: buf.toString('utf8', offset + 4, offset + 4 + 256).replace(/\x00.*/s, ''),
        maxInputChannels: buf.readInt32LE(offset + 260),
        maxOutputChannels: buf.readInt32LE(offset + 264),
        defaultSampleRate: buf.readDoubleLE(offset + 268),
        isDefaultInput: buf.readInt32LE(offset + 276),
        isDefaultOutput: buf.readInt32LE(offset + 280)
      })
    }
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
    const fn = bridge.func(type === 'input' ? 'int audio_set_input_device(int deviceId)' : 'int audio_set_output_device(int deviceId)')
    return fn(deviceId) === 0
  } catch (e) {
    logger.error('[IPC] audio:select-device failed:', e)
    return false
  }
})

ipcMain.handle('audio:set-pitch-params', async (_event, intensity: number, scaleType: number, transpose: number) => {
  try {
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

ipcMain.handle('audio:start', async () => {
  try {
    const bridge = loadBridge()
    if (!bridge) return false
    const fn = bridge.func('void audio_start(void)')
    fn()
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

// --- lyric:* ---
ipcMain.handle('lyric:fetch', async (_event, artist: string, title: string) => {
  return lyricService?.fetch(artist, title) ?? null
})
ipcMain.handle('lyric:import', async (_event, filePath: string) => {
  return lyricService?.importFromFile(filePath) ?? null
})
ipcMain.handle('lyric:clear-cache', async () => {
  return true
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
