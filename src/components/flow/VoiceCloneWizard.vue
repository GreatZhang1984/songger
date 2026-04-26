<template>
  <div class="voice-clone">
    <div class="steps">
      <!-- Step 1: Record / Upload -->
      <div class="step" :class="{ active: currentStep === 1, done: currentStep > 1 }">
        <h4>① 录制/上传参考音频</h4>
        <p class="desc">录制 10-30 秒清晰、无底噪的演唱片段</p>
        <div class="record-area">
          <button
            class="record-btn"
            :class="{ recording: isRecording }"
            @click="toggleRecording"
            :disabled="isUploading"
          >
            <span class="dot" />
            {{ isRecording ? `录制中 ${recordTime}s` : '开始录制' }}
          </button>
          <button class="secondary" @click="pickFile" :disabled="isRecording || isUploading">
            {{ isUploading ? '上传中...' : '上传文件' }}
          </button>
        </div>
        <!-- Recording visualization -->
        <div v-if="isRecording" class="waveform">
          <div
            v-for="(_, i) in 20"
            :key="i"
            class="bar"
            :style="{ height: `${Math.max(4, Math.random() * 40)}px` }"
          />
        </div>
        <!-- Playback -->
        <div v-if="audioUrl && !isRecording" class="playback">
          <audio :src="audioUrl" controls />
          <span class="file-info">{{ audioBlob ? (audioBlob.size / 1024).toFixed(0) : 0 }} KB</span>
        </div>
      </div>

      <!-- Step 2: Preview -->
      <div class="step" :class="{ active: currentStep === 2, done: currentStep > 2 }">
        <h4>② 预览效果</h4>
        <p class="desc">系统将提取音色特征，用于 AI 代唱</p>
        <button
          :disabled="!audioUrl || isProcessing"
          @click="processVoice"
          class="primary"
        >
          {{ isProcessing ? '处理中...' : '提取音色特征' }}
        </button>
        <p v-if="processError" class="error">{{ processError }}</p>
      </div>

      <!-- Step 3: Save -->
      <div class="step" :class="{ active: currentStep === 3 }">
        <h4>③ 保存音色</h4>
        <input v-model="voiceName" placeholder="输入音色名称（如：我的音色）" />
        <button
          class="primary"
          :disabled="!voiceName || isSaving"
          @click="saveVoice"
        >
          {{ isSaving ? '保存中...' : '确认保存' }}
        </button>
      </div>
    </div>

    <!-- Saved voices list -->
    <div v-if="voiceStore.voices.length > 0" class="saved-voices">
      <h4>已保存音色</h4>
      <div class="voice-list">
        <div
          v-for="v in voiceStore.voices"
          :key="v.id"
          class="voice-card"
          :class="{ active: voiceStore.currentVoiceId === v.id }"
          @click="voiceStore.selectVoice(v.id)"
        >
          <span class="name">{{ v.name }}</span>
          <span class="date">{{ formatDate(v.createdAt) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onUnmounted } from 'vue'
import { useVoiceStore } from '@/stores/voiceStore'

const voiceStore = useVoiceStore()

const currentStep = ref(1)
const isRecording = ref(false)
const isUploading = ref(false)
const isProcessing = ref(false)
const isSaving = ref(false)
const recordTime = ref(0)
const audioUrl = ref('')
const audioBlob = ref<Blob | null>(null)
const voiceName = ref('')
const processError = ref('')

let mediaRecorder: MediaRecorder | null = null
let recordedChunks: Blob[] = []
let recordTimer: ReturnType<typeof setInterval> | null = null
let stream: MediaStream | null = null

async function toggleRecording() {
  if (isRecording.value) {
    stopRecording()
  } else {
    await startRecording()
  }
}

async function startRecording() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        sampleRate: 48000,
        channelCount: 1
      }
    })

    recordedChunks = []
    mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' })

    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) recordedChunks.push(e.data)
    }

    mediaRecorder.onstop = () => {
      audioBlob.value = new Blob(recordedChunks, { type: 'audio/webm' })
      audioUrl.value = URL.createObjectURL(audioBlob.value)
      cleanupStream()
      currentStep.value = 2
    }

    mediaRecorder.start(100) // Collect data every 100ms
    isRecording.value = true
    recordTime.value = 0

    recordTimer = setInterval(() => {
      recordTime.value++
      // Auto-stop at 60 seconds
      if (recordTime.value >= 60) {
        stopRecording()
      }
    }, 1000)

  } catch (e) {
    alert('无法访问麦克风，请检查权限设置')
    console.error('Recording error:', e)
  }
}

function stopRecording() {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop()
  }
  isRecording.value = false
  if (recordTimer) {
    clearInterval(recordTimer)
    recordTimer = null
  }
}

function cleanupStream() {
  if (stream) {
    stream.getTracks().forEach(t => t.stop())
    stream = null
  }
}

async function pickFile() {
  try {
    isUploading.value = true
    const result = await window.electronAPI.openFileDialog({
      filters: [{ name: '音频文件', extensions: ['wav', 'mp3', 'ogg', 'webm', 'm4a'] }],
      properties: ['openFile']
    })

    if (!result.canceled && result.filePaths.length > 0) {
      const filePath = result.filePaths[0]
      // Read file and create blob URL for preview
      const response = await fetch(`file://${filePath}`)
      audioBlob.value = await response.blob()
      audioUrl.value = URL.createObjectURL(audioBlob.value)
      currentStep.value = 2
    }
  } catch (e) {
    console.error('File pick error:', e)
  } finally {
    isUploading.value = false
  }
}

async function processVoice() {
  if (!audioBlob.value) return
  isProcessing.value = true
  processError.value = ''

  try {
    // Convert webm blob to WAV and save via IPC
    const arrayBuffer = await audioBlob.value.arrayBuffer()
    const savedPath = await window.electronAPI.saveRecording(
      new Uint8Array(arrayBuffer),
      `voice_ref_${Date.now()}.webm`
    )

    if (savedPath) {
      // TODO: Call GPT-SoVITS voice registration API here
      // For MVP, just advance to step 3
      currentStep.value = 3
    } else {
      processError.value = '保存录音失败'
    }
  } catch (e) {
    processError.value = `处理失败: ${e}`
  } finally {
    isProcessing.value = false
  }
}

async function saveVoice() {
  if (!voiceName.value || !audioUrl.value) return
  isSaving.value = true

  try {
    // Save voice model reference
    await voiceStore.createVoice(voiceName.value, audioUrl.value)
    voiceName.value = ''
    currentStep.value = 1
    audioUrl.value = ''
    audioBlob.value = null
  } catch (e) {
    console.error('Save voice error:', e)
  } finally {
    isSaving.value = false
  }
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

onUnmounted(() => {
  stopRecording()
  cleanupStream()
})
</script>

<style scoped>
.voice-clone {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.steps {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.step {
  opacity: 0.4;
  transition: opacity 0.2s;
  padding: 16px;
  background: #1e1e22;
  border-radius: 10px;
}
.step.active {
  opacity: 1;
  background: #252529;
}
.step.done {
  opacity: 0.7;
}
.step h4 {
  margin: 0 0 6px 0;
  font-size: 14px;
}
.desc {
  margin: 0 0 12px 0;
  font-size: 12px;
  color: #888;
}
.record-area {
  display: flex;
  gap: 10px;
  align-items: center;
}
.record-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #2d6cdf;
  color: #fff;
  border: none;
  border-radius: 6px;
  padding: 8px 16px;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.2s;
}
.record-btn.recording {
  background: #ff4444;
  animation: pulse 1s infinite;
}
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.7; }
}
.dot {
  width: 8px;
  height: 8px;
  background: #fff;
  border-radius: 50%;
  display: inline-block;
}
button {
  background: #2d6cdf;
  color: #fff;
  border: none;
  border-radius: 6px;
  padding: 6px 14px;
  font-size: 13px;
  cursor: pointer;
}
button:disabled {
  background: #333;
  color: #666;
  cursor: not-allowed;
}
button.secondary {
  background: #2a2a2e;
  border: 1px solid #3a3a3e;
  color: #aaa;
}
.waveform {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 40px;
  margin-top: 10px;
}
.waveform .bar {
  width: 4px;
  background: #2d6cdf;
  border-radius: 2px;
  animation: wave 0.5s infinite ease-in-out alternate;
}
@keyframes wave {
  0% { transform: scaleY(0.3); }
  100% { transform: scaleY(1); }
}
.playback {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 10px;
}
.playback audio {
  flex: 1;
  max-width: 300px;
}
.file-info {
  font-size: 12px;
  color: #666;
}
.error {
  color: #ff4444;
  font-size: 12px;
  margin-top: 8px;
}
input {
  background: #252529;
  color: #e8e8ec;
  border: 1px solid #3a3a3e;
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 14px;
  outline: none;
  margin-bottom: 10px;
  width: 100%;
  max-width: 280px;
  box-sizing: border-box;
}
.saved-voices {
  margin-top: 10px;
  padding-top: 16px;
  border-top: 1px solid #2a2a2e;
}
.saved-voices h4 {
  margin: 0 0 10px 0;
  font-size: 13px;
  color: #888;
}
.voice-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.voice-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  background: #252529;
  border: 1px solid #3a3a3e;
  border-radius: 8px;
  padding: 10px 14px;
  cursor: pointer;
  min-width: 120px;
}
.voice-card.active {
  border-color: #2d6cdf;
  background: #1a2a3e;
}
.voice-card .name {
  font-size: 13px;
  font-weight: 500;
}
.voice-card .date {
  font-size: 11px;
  color: #666;
}
</style>
