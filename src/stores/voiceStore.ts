import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export interface VoiceModel {
  id: string
  name: string
  referencePath: string
  createdAt: string
}

export const useVoiceStore = defineStore('voice', () => {
  const voices = ref<VoiceModel[]>([])
  const currentVoiceId = ref<string | null>(null)
  const isLoading = ref(false)

  const currentVoice = computed(() =>
    voices.value.find(v => v.id === currentVoiceId.value) || null
  )

  async function loadVoices() {
    isLoading.value = true
    try {
      const files = await window.electronAPI.listVoices()
      // listVoices returns [{id, name, path, createdAt}]
      voices.value = files.map((f: any) => ({
        id: f.id,
        name: f.name,
        referencePath: f.path,
        createdAt: f.createdAt
      }))
    } catch (e) {
      console.error('[voiceStore] loadVoices failed:', e)
    } finally {
      isLoading.value = false
    }
  }

  async function createVoice(name: string, audioData: Uint8Array) {
    const filename = `${name}_${Date.now()}.wav`
    const savedPath = await window.electronAPI.saveRecording(audioData, filename)
    if (!savedPath) {
      throw new Error('Failed to save voice recording')
    }
    const voice: VoiceModel = {
      id: filename,
      name,
      referencePath: savedPath,
      createdAt: new Date().toISOString()
    }
    voices.value.push(voice)
    currentVoiceId.value = voice.id
    return voice
  }

  function selectVoice(id: string) {
    currentVoiceId.value = id
  }

  async function deleteVoice(id: string) {
    voices.value = voices.value.filter(v => v.id !== id)
    if (currentVoiceId.value === id) {
      currentVoiceId.value = null
    }
  }

  return {
    voices, currentVoiceId, currentVoice, isLoading,
    loadVoices, createVoice, selectVoice, deleteVoice
  }
})
