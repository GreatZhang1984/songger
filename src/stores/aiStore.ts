import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export type ServiceName = 'demucs' | 'gptsovits' | 'rvc'
export type ServiceState = 'idle' | 'starting' | 'ready' | 'error'
export type AppMode = 'live' | 'cover' | 'follow'

export const useAIStore = defineStore('ai', () => {
  // --- Service states ---
  const services = ref<Record<ServiceName, ServiceState>>({
    demucs: 'idle',
    gptsovits: 'idle',
    rvc: 'idle'
  })

  // --- GPU / VRAM ---
  const gpuAvailable = ref(false)
  const gpuName = ref('')
  const vramUsedMB = ref(0)
  const vramTotalMB = ref(0)
  const vramWarning = ref(false)

  // --- Mode switching ---
  const currentMode = ref<AppMode>('live')
  const isSwitchingMode = ref(false)

  // --- Computed ---
  const allReady = computed(() =>
    services.value.demucs === 'ready' &&
    services.value.gptsovits === 'ready' &&
    services.value.rvc === 'ready'
  )

  const canStartFollow = computed(() =>
    services.value.rvc === 'ready'
  )

  const canStartCover = computed(() =>
    services.value.gptsovits === 'ready'
  )

  const isAnyServiceRunning = computed(() =>
    Object.values(services.value).some(s => s === 'starting' || s === 'ready')
  )

  // --- Actions ---
  async function refreshStatus() {
    const status = await window.electronAPI.getServiceStatus()
    services.value = { ...services.value, ...status }
  }

  async function checkGpu() {
    try {
      const result = await window.electronAPI.checkGpu()
      gpuAvailable.value = result.available
      gpuName.value = result.name || ''
      vramTotalMB.value = result.totalMB || 0
    } catch (e) {
      console.error('[aiStore] checkGpu failed:', e)
      gpuAvailable.value = false
    }
  }

  async function refreshVram() {
    try {
      const result = await window.electronAPI.getVramUsage()
      vramUsedMB.value = result.usedMB || 0
      vramTotalMB.value = result.totalMB || 0
      // Warn if VRAM usage > 90%
      vramWarning.value = vramTotalMB.value > 0 && (vramUsedMB.value / vramTotalMB.value) > 0.9
    } catch {
      // nvidia-smi not available
    }
  }

  async function startService(service: ServiceName) {
    services.value[service] = 'starting'
    try {
      const ok = await window.electronAPI.startService(service)
      if (!ok) {
        services.value[service] = 'error'
      }
      // Status will be updated via onServiceStatusChange event
    } catch (e) {
      console.error(`[aiStore] startService(${service}) failed:`, e)
      services.value[service] = 'error'
    }
  }

  async function stopService(service: ServiceName) {
    await window.electronAPI.stopService(service)
    services.value[service] = 'idle'
  }

  /**
   * Switch between modes (live / cover / follow).
   * Handles GPU mutex: stops conflicting AI service before starting the new one.
   */
  async function switchMode(newMode: AppMode) {
    if (newMode === currentMode.value) return
    if (isSwitchingMode.value) return

    isSwitchingMode.value = true
    try {
      // Stop current AI service if switching between cover and follow
      if (currentMode.value === 'cover' && services.value.gptsovits !== 'idle') {
        await stopService('gptsovits')
      }
      if (currentMode.value === 'follow' && services.value.rvc !== 'idle') {
        await stopService('rvc')
      }

      currentMode.value = newMode

      // Auto-start required service for new mode
      if (newMode === 'cover' && services.value.gptsovits === 'idle') {
        await startService('gptsovits')
      }
      if (newMode === 'follow' && services.value.rvc === 'idle') {
        await startService('rvc')
      }
    } finally {
      isSwitchingMode.value = false
    }
  }

  function setupStatusListener() {
    window.electronAPI.onServiceStatusChange((status: Record<string, string>) => {
      for (const [key, val] of Object.entries(status)) {
        if (key in services.value) {
          services.value[key as ServiceName] = val as ServiceState
        }
      }
    })
  }

  return {
    services, gpuAvailable, gpuName, vramUsedMB, vramTotalMB, vramWarning,
    currentMode, isSwitchingMode,
    allReady, canStartFollow, canStartCover, isAnyServiceRunning,
    refreshStatus, checkGpu, refreshVram, startService, stopService,
    switchMode, setupStatusListener
  }
})
