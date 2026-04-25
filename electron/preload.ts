import { contextBridge, ipcRenderer } from 'electron'

const electronAPI = {
  // system:*
  getConfig: () => ipcRenderer.invoke('system:get-config'),
  setConfig: (key: string, value: unknown) => ipcRenderer.invoke('system:set-config', key, value),
  getAppDataPath: () => ipcRenderer.invoke('system:get-app-data-path'),
  getLogsPath: () => ipcRenderer.invoke('system:get-logs-path'),

  // audio:*
  enumerateDevices: () => ipcRenderer.invoke('audio:enumerate-devices'),
  selectDevice: (type: 'input' | 'output', deviceId: number) =>
    ipcRenderer.invoke('audio:select-device', type, deviceId),
  setPitchParams: (intensity: number, scaleType: number, transpose: number) =>
    ipcRenderer.invoke('audio:set-pitch-params', intensity, scaleType, transpose),
  setTrackVolume: (trackId: number, volume: number) =>
    ipcRenderer.invoke('audio:set-track-volume', trackId, volume),
  startAudio: () => ipcRenderer.invoke('audio:start'),
  stopAudio: () => ipcRenderer.invoke('audio:stop'),
  onAudioTick: (callback: (posMs: number) => void) =>
    ipcRenderer.on('audio:tick', (_event, posMs: number) => callback(posMs)),
  onDeviceChange: (callback: (eventCode: number) => void) =>
    ipcRenderer.on('audio:device-change', (_event, eventCode: number) => callback(eventCode)),

  // ai:*
  getServiceStatus: () => ipcRenderer.invoke('ai:service-status'),
  startService: (service: 'demucs' | 'gptsovits' | 'rvc') => ipcRenderer.invoke('ai:start-service', service),
  stopService: (service: 'demucs' | 'gptsovits' | 'rvc') => ipcRenderer.invoke('ai:stop-service', service),
  onServiceStatusChange: (callback: (status: Record<string, string>) => void) =>
    ipcRenderer.on('ai:service-status-change', (_event, status) => callback(status)),

  // lyric:*
  fetchLyric: (artist: string, title: string) => ipcRenderer.invoke('lyric:fetch', artist, title),
  importLyric: (filePath: string) => ipcRenderer.invoke('lyric:import', filePath),
  clearLyricCache: () => ipcRenderer.invoke('lyric:clear-cache'),

  // project:*
  createProject: (songPath: string) => ipcRenderer.invoke('project:create', songPath),
  listProjects: () => ipcRenderer.invoke('project:list'),
  getProject: (projectId: string) => ipcRenderer.invoke('project:get', projectId),
  deleteProject: (projectId: string) => ipcRenderer.invoke('project:delete', projectId),

  // utils
  removeAllListeners: (channel: string) => ipcRenderer.removeAllListeners(channel)
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)

export type ElectronAPI = typeof electronAPI
