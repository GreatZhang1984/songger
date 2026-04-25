import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export type ServiceName = 'demucs' | 'gptsovits' | 'rvc'
export type ServiceState = 'idle' | 'starting' | 'ready' | 'error'

export const useAIStore = defineStore('ai', () => {
  const services = ref<Record<ServiceName, ServiceState>>({
    demucs: 'idle',
    gptsovits: 'idle',
    rvc: 'idle'
  })
  const vramUsedMB = ref(0)
  const vramTotalMB = ref(0)

  const allReady = computed(() =>
    services.value.demucs === 'ready' &&
    services.value.gptsovits === 'ready' &&
    services.value.rvc === 'ready'
  )

  async function refreshStatus() {
    const status = await window.electronAPI.getServiceStatus()
    services.value = { ...services.value, ...status }
  }

  return { services, vramUsedMB, vramTotalMB, allReady, refreshStatus }
})
