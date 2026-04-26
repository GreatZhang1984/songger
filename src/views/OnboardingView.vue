<template>
  <div class="onboarding">
    <div class="card">
      <h1>欢迎使用 Songger</h1>
      <p class="subtitle">AI 修音 · 代唱 · 跟唱 · 直播</p>

      <!-- GPU 检测提示 -->
      <div v-if="gpuChecked && !gpuAvailable" class="gpu-warning">
        ⚠️ 未检测到 NVIDIA GPU。AI 代唱和跟唱功能需要 GPU 支持，当前仅可使用修音和混音功能。
      </div>
      <div v-if="gpuChecked && gpuAvailable" class="gpu-ok">
        ✅ 检测到 {{ gpuName }}（{{ gpuVramGB }}GB 显存）
      </div>

      <div class="steps">
        <div class="step" :class="{ done: step > 1, active: step === 1 }">
          <div class="num">1</div>
          <div class="info">
            <h3>安装 VB-Cable</h3>
            <p>用于将混音输出到直播平台（OBS / 抖音）</p>
            <div v-if="step === 1" class="actions">
              <button @click="checkVBCable">检测是否已安装</button>
              <a href="https://vb-audio.com/Cable/" target="_blank">前往官网下载</a>
            </div>
            <p v-if="vbStatus" class="status" :class="vbStatus.type">{{ vbStatus.text }}</p>
          </div>
        </div>

        <div class="step" :class="{ done: step > 2, active: step === 2 }">
          <div class="num">2</div>
          <div class="info">
            <h3>选择麦克风</h3>
            <p>选择你的输入音频设备</p>
            <DeviceSelector v-if="step === 2" />
            <div v-if="step === 2" class="actions" style="margin-top: 12px">
              <button class="primary" @click="step = 3">下一步</button>
            </div>
          </div>
        </div>

        <div class="step" :class="{ done: step > 3, active: step === 3 }">
          <div class="num">3</div>
          <div class="info">
            <h3>下载 AI 模型</h3>
            <p>首次使用需要下载约 7GB 的 AI 模型文件</p>

            <!-- Model list -->
            <div v-if="step === 3 && modelList.length > 0" class="model-list">
              <div v-for="m in modelList" :key="m.name" class="model-item">
                <span class="model-name">{{ m.name }}</span>
                <span class="model-purpose">{{ m.purpose }}</span>
                <span class="model-size">{{ formatSize(m.sizeBytes) }}</span>
                <span class="model-status" :class="m.installed ? 'installed' : 'missing'">
                  {{ m.installed ? '✅ 已安装' : '⬇️ 待下载' }}
                </span>
              </div>
            </div>

            <!-- Download progress -->
            <div v-if="isDownloading" class="download-progress">
              <p>正在下载: {{ downloadingName }}</p>
              <div class="progress-bar">
                <div class="progress-fill" :style="{ width: downloadPercent + '%' }"></div>
              </div>
              <p class="progress-text">{{ formatSize(downloadedBytes) }} / {{ formatSize(downloadTotalBytes) }}</p>
            </div>

            <div v-if="downloadError" class="status error">❌ {{ downloadError }}</div>
            <div v-if="downloadDone" class="status ok">✅ 所有模型下载完成</div>

            <div v-if="step === 3" class="actions">
              <button @click="goHome">跳过（后续下载）</button>
              <button class="primary" @click="startModelDownload" :disabled="isDownloading">
                {{ isDownloading ? '下载中...' : '开始下载' }}
              </button>
              <button v-if="isDownloading" class="danger" @click="cancelDownload">取消</button>
            </div>
          </div>
        </div>
      </div>

      <button class="start-btn" :disabled="step < 3 || isDownloading" @click="goHome">
        开始使用
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAudioStore } from '@/stores/audioStore'
import DeviceSelector from '@/components/DeviceSelector.vue'

const router = useRouter()
const audioStore = useAudioStore()

const step = ref(1)
const vbStatus = ref<{ type: 'ok' | 'error'; text: string } | null>(null)

// GPU detection
const gpuChecked = ref(false)
const gpuAvailable = ref(false)
const gpuName = ref('')
const gpuVramGB = ref(0)

// Model download
const modelList = ref<Array<{ name: string; purpose: string; sizeBytes: number; installed: boolean }>>([])
const isDownloading = ref(false)
const downloadingName = ref('')
const downloadedBytes = ref(0)
const downloadTotalBytes = ref(0)
const downloadPercent = ref(0)
const downloadError = ref('')
const downloadDone = ref(false)

onMounted(async () => {
  audioStore.loadDevices()

  // Check GPU
  try {
    const result = await window.electronAPI.checkGpu()
    gpuAvailable.value = result.available
    gpuName.value = result.name || ''
    gpuVramGB.value = Math.round((result.totalMB || 0) / 1024)
    gpuChecked.value = true
  } catch {
    gpuChecked.value = true
  }

  // Check models
  try {
    modelList.value = await window.electronAPI.checkModels()
  } catch { /* ignore */ }

  // Listen for download events
  window.electronAPI.onModelDownloadProgress((data) => {
    downloadingName.value = data.name
    downloadedBytes.value = data.downloaded
    downloadTotalBytes.value = data.total
    downloadPercent.value = data.total > 0 ? Math.round(data.downloaded / data.total * 100) : 0
  })
  window.electronAPI.onModelDownloadDone(() => {
    isDownloading.value = false
    downloadDone.value = true
  })
  window.electronAPI.onModelDownloadError((error) => {
    isDownloading.value = false
    downloadError.value = error
  })
})

onUnmounted(() => {
  window.electronAPI.removeAllListeners('model:download-progress')
  window.electronAPI.removeAllListeners('model:download-done')
  window.electronAPI.removeAllListeners('model:download-error')
})

async function checkVBCable() {
  try {
    const devices = await window.electronAPI.enumerateDevices()
    const hasCable = devices.some((d: any) =>
      d.name.toLowerCase().includes('cable') ||
      d.name.toLowerCase().includes('vb-audio')
    )
    if (hasCable) {
      vbStatus.value = { type: 'ok', text: '✅ 已检测到 VB-Cable' }
      step.value = 2
    } else {
      vbStatus.value = { type: 'error', text: '❌ 未检测到 VB-Cable，请先安装' }
    }
  } catch {
    vbStatus.value = { type: 'error', text: '❌ 检测设备失败' }
  }
}

async function startModelDownload() {
  isDownloading.value = true
  downloadError.value = ''
  downloadDone.value = false
  await window.electronAPI.startModelDownload()
}

async function cancelDownload() {
  await window.electronAPI.cancelModelDownload()
  isDownloading.value = false
}

function formatSize(bytes: number): string {
  if (bytes >= 1_000_000_000) return (bytes / 1_000_000_000).toFixed(1) + ' GB'
  if (bytes >= 1_000_000) return (bytes / 1_000_000).toFixed(0) + ' MB'
  return (bytes / 1_000).toFixed(0) + ' KB'
}

function goHome() {
  router.push('/')
}
</script>

<style scoped>
.onboarding {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding: 40px;
}
.card {
  background: #1a1a1e;
  border-radius: 16px;
  padding: 40px;
  max-width: 640px;
  width: 100%;
}
h1 { margin: 0 0 8px 0; font-size: 28px; }
.subtitle { color: #888; margin: 0 0 16px 0; }
.gpu-warning {
  background: #3a2a00;
  border: 1px solid #665500;
  border-radius: 8px;
  padding: 10px 14px;
  margin-bottom: 20px;
  font-size: 13px;
  color: #ffcc00;
}
.gpu-ok {
  background: #0a2a0a;
  border: 1px solid #006600;
  border-radius: 8px;
  padding: 10px 14px;
  margin-bottom: 20px;
  font-size: 13px;
  color: #44ff44;
}
.steps {
  display: flex;
  flex-direction: column;
  gap: 20px;
  margin-bottom: 32px;
}
.step {
  display: flex;
  gap: 16px;
  opacity: 0.5;
  transition: opacity 0.2s;
}
.step.active, .step.done { opacity: 1; }
.num {
  width: 32px; height: 32px;
  border-radius: 50%;
  background: #2a2a2e;
  display: flex; align-items: center; justify-content: center;
  font-size: 14px; font-weight: 600; flex-shrink: 0;
}
.step.done .num { background: #2d6cdf; }
.step.active .num { background: #3a7eef; }
.info h3 { margin: 0 0 4px 0; font-size: 15px; }
.info p { margin: 0; font-size: 13px; color: #888; }
.actions {
  display: flex; gap: 10px; margin-top: 10px;
}
.actions button, .actions a {
  background: #2a2a2e; color: #e8e8ec;
  border: 1px solid #3a3a3e; border-radius: 6px;
  padding: 6px 14px; font-size: 13px;
  text-decoration: none; cursor: pointer;
}
.actions button.primary { background: #2d6cdf; border-color: #2d6cdf; }
.actions button.danger { background: #cc3333; border-color: #cc3333; }
.actions button:disabled { opacity: 0.5; cursor: not-allowed; }
.status { margin-top: 8px; font-size: 13px; }
.status.ok { color: #44ff44; }
.status.error { color: #ff4444; }
.model-list {
  margin: 12px 0;
  display: flex; flex-direction: column; gap: 6px;
}
.model-item {
  display: flex; align-items: center; gap: 10px;
  background: #222226; border-radius: 6px; padding: 8px 12px;
  font-size: 13px;
}
.model-name { font-weight: 600; min-width: 140px; }
.model-purpose { color: #888; flex: 1; }
.model-size { color: #aaa; min-width: 60px; text-align: right; }
.model-status.installed { color: #44ff44; }
.model-status.missing { color: #ffaa00; }
.download-progress { margin: 12px 0; }
.progress-bar {
  height: 6px; background: #333; border-radius: 3px; overflow: hidden;
}
.progress-fill {
  height: 100%; background: #2d6cdf; border-radius: 3px;
  transition: width 0.3s;
}
.progress-text { font-size: 12px; color: #888; margin-top: 4px; }
.start-btn {
  width: 100%; background: #2d6cdf; color: #fff;
  border: none; border-radius: 8px; padding: 12px;
  font-size: 16px; cursor: pointer;
}
.start-btn:disabled { background: #333; color: #666; cursor: not-allowed; }
</style>
