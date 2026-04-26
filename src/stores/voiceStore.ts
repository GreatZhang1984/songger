import { defineStore } from 'pinia'
import { ref } from 'vue'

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

  async function loadVoices() {
    // TODO: Load from main process storage
    // For now, use in-memory list
  }

  async function createVoice(name: string, referencePath: string) {
    const voice: VoiceModel = {
      id: `voice_${Date.now()}`,
      name,
      referencePath,
      createdAt: new Date().toISOString()
    }
    voices.value.push(voice)
    currentVoiceId.value = voice.id
    return voice
  }

  function selectVoice(id: string) {
    currentVoiceId.value = id
  }

  return {
    voices, currentVoiceId, isLoading,
    loadVoices, createVoice, selectVoice
  }
})
