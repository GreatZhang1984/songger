import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export type AudioStatus = 'idle' | 'loading' | 'ready' | 'running' | 'error'

export const useAudioStore = defineStore('audio', () => {
  const status = ref<AudioStatus>('idle')
  const inputDeviceId = ref(-1)
  const outputDeviceId = ref(-1)
  const devices = ref<{ id: number; name: string; maxInputChannels: number; maxOutputChannels: number; isDefault: boolean }[]>([])

  const pitchIntensity = ref(0.5)
  const pitchScaleType = ref(0)
  const pitchTranspose = ref(0)

  const trackVolumes = ref([1.0, 1.0, 1.0]) // [人声, 伴奏, AI跟唱]

  const isReady = computed(() => status.value === 'ready' || status.value === 'running')
  const isRunning = computed(() => status.value === 'running')

  async function loadDevices() {
    status.value = 'loading'
    try {
      devices.value = await window.electronAPI.enumerateDevices()
      status.value = 'ready'
    } catch (e) {
      status.value = 'error'
      console.error('[audioStore] loadDevices failed', e)
    }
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

  return {
    status, inputDeviceId, outputDeviceId, devices,
    pitchIntensity, pitchScaleType, pitchTranspose, trackVolumes,
    isReady, isRunning,
    loadDevices, setPitchParams, setTrackVolume
  }
})
