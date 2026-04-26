import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export type AudioStatus = 'idle' | 'loading' | 'ready' | 'running' | 'error'

export interface AudioDevice {
  id: number
  name: string
  maxInputChannels: number
  maxOutputChannels: number
  defaultSampleRate: number
  isDefaultInput: boolean
  isDefaultOutput: boolean
}

export interface AudioStats {
  xrunCount: number
  inputLatencyMs: number
  outputLatencyMs: number
  totalLatencyMs: number
  bufferSize: number
  sampleRate: number
}

export const useAudioStore = defineStore('audio', () => {
  const status = ref<AudioStatus>('idle')
  const inputDeviceId = ref(-1)
  const outputDeviceId = ref(-1)
  const devices = ref<AudioDevice[]>([])

  const pitchIntensity = ref(0.5)
  const pitchScaleType = ref(0)
  const pitchTranspose = ref(0)

  const trackVolumes = ref([1.0, 1.0, 1.0]) // [人声, 伴奏, AI跟唱]
  const rmsLevels = ref([-99.0, -99.0, -99.0]) // dBFS

  const wasapiExclusive = ref(false)
  const audioStats = ref<AudioStats | null>(null)
  const aiCoverEnabled = ref(false)

  const isReady = computed(() => status.value === 'ready' || status.value === 'running')
  const isRunning = computed(() => status.value === 'running')

  async function loadDevices() {
    status.value = 'loading'
    try {
      const result = await window.electronAPI.enumerateDevices()
      devices.value = result.map((d: any) => ({
        id: d.id,
        name: d.name,
        maxInputChannels: d.maxInputChannels,
        maxOutputChannels: d.maxOutputChannels,
        defaultSampleRate: d.defaultSampleRate,
        isDefaultInput: d.isDefaultInput,
        isDefaultOutput: d.isDefaultOutput
      }))

      // Auto-select defaults if not already set, and sync to main process
      if (inputDeviceId.value < 0) {
        const defaultIn = devices.value.find(d => d.isDefaultInput)
        if (defaultIn) {
          inputDeviceId.value = defaultIn.id
          await selectDevice('input', defaultIn.id)
        }
      }
      if (outputDeviceId.value < 0) {
        const defaultOut = devices.value.find(d => d.isDefaultOutput)
        if (defaultOut) {
          outputDeviceId.value = defaultOut.id
          await selectDevice('output', defaultOut.id)
        }
      }

      status.value = 'ready'
    } catch (e) {
      status.value = 'error'
      console.error('[audioStore] loadDevices failed', e)
    }
  }

  async function selectDevice(type: 'input' | 'output', deviceId: number) {
    if (type === 'input') inputDeviceId.value = deviceId
    else outputDeviceId.value = deviceId
    await window.electronAPI.selectDevice(type, deviceId)
  }

  async function setWasapiExclusive(enable: boolean) {
    wasapiExclusive.value = enable
    await window.electronAPI.setWasapiExclusive(enable)
  }

  async function setAiCoverEnabled(enable: boolean) {
    aiCoverEnabled.value = enable
    await window.electronAPI.setAiCoverEnabled(enable)
  }

  async function setPitchParams(intensity: number, scaleType: number, transpose: number) {
    await window.electronAPI.setPitchParams(intensity, scaleType, transpose)
    pitchIntensity.value = intensity
    pitchScaleType.value = scaleType
    pitchTranspose.value = transpose
  }

  async function setTrackVolume(trackId: number, volume: number) {
    await window.electronAPI.setTrackVolume(trackId, volume)
    trackVolumes.value[trackId] = volume
  }

  async function loadAccompaniment(wavPath: string) {
    await window.electronAPI.loadAccompaniment(wavPath)
  }

  async function startAudio(): Promise<boolean> {
    try {
      status.value = 'running'
      const ok = await window.electronAPI.startAudio()
      if (!ok) {
        console.error('[audioStore] startAudio returned false')
        status.value = 'error'
      }
      return ok
    } catch (e: any) {
      console.error('[audioStore] startAudio failed:', e)
      status.value = 'error'
      return false
    }
  }

  async function stopAudio(): Promise<boolean> {
    try {
      status.value = 'ready'
      const ok = await window.electronAPI.stopAudio()
      return ok
    } catch (e: any) {
      console.error('[audioStore] stopAudio failed:', e)
      return false
    }
  }

  function setupRmsListener() {
    window.electronAPI.onRmsLevels((levels: number[]) => {
      rmsLevels.value = levels
    })
  }

  function setupStatsListener() {
    window.electronAPI.onAudioStats((stats: AudioStats) => {
      audioStats.value = stats
    })
  }

  return {
    status, inputDeviceId, outputDeviceId, devices,
    pitchIntensity, pitchScaleType, pitchTranspose, trackVolumes, rmsLevels,
    wasapiExclusive, audioStats, aiCoverEnabled,
    isReady, isRunning,
    loadDevices, selectDevice, setWasapiExclusive, setAiCoverEnabled,
    setPitchParams, setTrackVolume, loadAccompaniment, startAudio, stopAudio,
    setupRmsListener, setupStatsListener
  }
})
