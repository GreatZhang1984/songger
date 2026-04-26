import { contextBridge, ipcRenderer } from 'electron'

const electronAPI = {
  // system:*
  getConfig: () => ipcRenderer.invoke('system:get-config'),
  setConfig: (key: string, value: unknown) => ipcRenderer.invoke('system:set-config', key, value),
  getAppDataPath: () => ipcRenderer.invoke('system:get-app-data-path'),
  getLogsPath: () => ipcRenderer.invoke('system:get-logs-path'),
  checkGpu: () => ipcRenderer.invoke('system:check-gpu'),
  getVramUsage: () => ipcRenderer.invoke('system:get-vram-usage'),

  // dialog:*
  openFileDialog: (options?: { filters?: Electron.FileFilter[], properties?: ('openFile' | 'openDirectory' | 'multiSelections')[] }) =>
    ipcRenderer.invoke('dialog:open-file', options),

  // audio:*
  enumerateDevices: () => ipcRenderer.invoke('audio:enumerate-devices'),
  selectDevice: (type: 'input' | 'output', deviceId: number) =>
    ipcRenderer.invoke('audio:select-device', type, deviceId),
  setWasapiExclusive: (enable: boolean) =>
    ipcRenderer.invoke('audio:set-wasapi-exclusive', enable),
  getAudioStats: () => ipcRenderer.invoke('audio:get-stats'),
  setAiCoverEnabled: (enable: boolean) =>
    ipcRenderer.invoke('audio:set-ai-cover-enabled', enable),
  setPitchParams: (intensity: number, scaleType: number, transpose: number) =>
    ipcRenderer.invoke('audio:set-pitch-params', intensity, scaleType, transpose),
  setTrackVolume: (trackId: number, volume: number) =>
    ipcRenderer.invoke('audio:set-track-volume', trackId, volume),
  loadAccompaniment: (wavPath: string) => ipcRenderer.invoke('audio:load-accompaniment', wavPath),
  startAudio: () => ipcRenderer.invoke('audio:start'),
  stopAudio: () => ipcRenderer.invoke('audio:stop'),

  // audio events
  onAudioTick: (callback: (posMs: number) => void) =>
    ipcRenderer.on('audio:tick', (_event, posMs: number) => callback(posMs)),
  onRmsLevels: (callback: (levels: number[]) => void) =>
    ipcRenderer.on('audio:rms-levels', (_event, levels: number[]) => callback(levels)),
  onAudioStats: (callback: (stats: { xrunCount: number, inputLatencyMs: number, outputLatencyMs: number, totalLatencyMs: number, bufferSize: number, sampleRate: number }) => void) =>
    ipcRenderer.on('audio:stats', (_event, stats) => callback(stats)),
  onDeviceChange: (callback: (eventCode: number) => void) =>
    ipcRenderer.on('audio:device-change', (_event, eventCode: number) => callback(eventCode)),

  // ai:*
  getServiceStatus: () => ipcRenderer.invoke('ai:service-status'),
  startService: (service: 'demucs' | 'gptsovits' | 'rvc') => ipcRenderer.invoke('ai:start-service', service),
  stopService: (service: 'demucs' | 'gptsovits' | 'rvc') => ipcRenderer.invoke('ai:stop-service', service),
  onServiceStatusChange: (callback: (status: Record<string, string>) => void) =>
    ipcRenderer.on('ai:service-status-change', (_event, status) => callback(status)),

  // ai:separation
  startSeparation: (projectId: string, inputPath: string, outputDir: string) =>
    ipcRenderer.invoke('ai:start-separation', projectId, inputPath, outputDir),
  cancelSeparation: (projectId: string) =>
    ipcRenderer.invoke('ai:cancel-separation', projectId),
  onSeparationProgress: (callback: (data: { projectId: string, progress: number, done?: boolean, error?: string, noVocalsPath?: string, vocalsPath?: string }) => void) =>
    ipcRenderer.on('ai:separation-progress', (_event, data) => callback(data)),

  // model:*
  checkModels: () => ipcRenderer.invoke('model:check'),
  startModelDownload: () => ipcRenderer.invoke('model:start-download'),
  cancelModelDownload: () => ipcRenderer.invoke('model:cancel-download'),
  onModelDownloadProgress: (callback: (data: { name: string, downloaded: number, total: number }) => void) =>
    ipcRenderer.on('model:download-progress', (_event, data) => callback(data)),
  onModelDownloadDone: (callback: () => void) =>
    ipcRenderer.on('model:download-done', (_event) => callback()),
  onModelDownloadError: (callback: (error: string) => void) =>
    ipcRenderer.on('model:download-error', (_event, error: string) => callback(error)),

  // lyric:*
  fetchLyric: (artist: string, title: string) => ipcRenderer.invoke('lyric:fetch', artist, title),
  importLyric: (filePath: string) => ipcRenderer.invoke('lyric:import', filePath),
  clearLyricCache: () => ipcRenderer.invoke('lyric:clear-cache'),

  // project:*
  createProject: (songPath: string) => ipcRenderer.invoke('project:create', songPath),
  listProjects: () => ipcRenderer.invoke('project:list'),
  getProject: (projectId: string) => ipcRenderer.invoke('project:get', projectId),
  updateProject: (projectId: string, patch: Record<string, unknown>) => ipcRenderer.invoke('project:update', projectId, patch),
  deleteProject: (projectId: string) => ipcRenderer.invoke('project:delete', projectId),
  saveProjectLyric: (projectId: string, lrcText: string) => ipcRenderer.invoke('project:save-lyric', projectId, lrcText),

  // voice:*
  saveRecording: (data: Uint8Array, filename: string) =>
    ipcRenderer.invoke('voice:save-recording', data, filename),
  listVoices: () => ipcRenderer.invoke('voice:list'),
  deleteVoice: (voiceId: string) => ipcRenderer.invoke('voice:delete', voiceId),

  // audio:convert
  convertAudio: (inputPath: string) =>
    ipcRenderer.invoke('audio:convert', inputPath),

  // utils
  removeAllListeners: (channel: string) => ipcRenderer.removeAllListeners(channel)
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)

export type ElectronAPI = typeof electronAPI
