<template>
  <div class="onboarding">
    <div class="card">
      <h1>欢迎使用 Songger</h1>
      <p class="subtitle">AI 修音 · 代唱 · 跟唱 · 直播</p>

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
          </div>
        </div>

        <div class="step" :class="{ done: step > 3, active: step === 3 }">
          <div class="num">3</div>
          <div class="info">
            <h3>下载 AI 模型</h3>
            <p>首次使用需要下载约 7GB 的 AI 模型文件</p>
            <div v-if="step === 3" class="actions">
              <button @click="goHome">跳过（后续下载）</button>
              <button class="primary" @click="startModelDownload">开始下载</button>
            </div>
          </div>
        </div>
      </div>

      <button class="start-btn" :disabled="step < 3" @click="goHome">
        开始使用
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAudioStore } from '@/stores/audioStore'
import DeviceSelector from '@/components/DeviceSelector.vue'

const router = useRouter()
const audioStore = useAudioStore()

const step = ref(1)
const vbStatus = ref<{ type: 'ok' | 'error'; text: string } | null>(null)

onMounted(() => {
  audioStore.loadDevices()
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
  } catch (e) {
    vbStatus.value = { type: 'error', text: '❌ 检测设备失败' }
  }
}

function startModelDownload() {
  // TODO: Phase 7 启动 ModelDownloader
  step.value = 3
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
  max-width: 600px;
  width: 100%;
}
h1 {
  margin: 0 0 8px 0;
  font-size: 28px;
}
.subtitle {
  color: #888;
  margin: 0 0 32px 0;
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
.step.active, .step.done {
  opacity: 1;
}
.num {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #2a2a2e;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 600;
  flex-shrink: 0;
}
.step.done .num {
  background: #2d6cdf;
}
.step.active .num {
  background: #3a7eef;
}
.info h3 {
  margin: 0 0 4px 0;
  font-size: 15px;
}
.info p {
  margin: 0;
  font-size: 13px;
  color: #888;
}
.actions {
  display: flex;
  gap: 10px;
  margin-top: 10px;
}
.actions button, .actions a {
  background: #2a2a2e;
  color: #e8e8ec;
  border: 1px solid #3a3a3e;
  border-radius: 6px;
  padding: 6px 14px;
  font-size: 13px;
  text-decoration: none;
  cursor: pointer;
}
.actions button.primary {
  background: #2d6cdf;
  border-color: #2d6cdf;
}
.status {
  margin-top: 8px;
  font-size: 13px;
}
.status.ok { color: #44ff44; }
.status.error { color: #ff4444; }
.start-btn {
  width: 100%;
  background: #2d6cdf;
  color: #fff;
  border: none;
  border-radius: 8px;
  padding: 12px;
  font-size: 16px;
  cursor: pointer;
}
.start-btn:disabled {
  background: #333;
  color: #666;
  cursor: not-allowed;
}
</style>
