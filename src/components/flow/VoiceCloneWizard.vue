<template>
  <div class="voice-clone">
    <div class="steps">
      <div class="step" :class="{ active: currentStep === 1 }">
        <h4>① 录制/上传参考音频</h4>
        <p class="desc">录制 10-30 秒清晰、无底噪的演唱片段</p>
        <div class="actions">
          <button @click="startRecording" :disabled="isRecording">
            {{ isRecording ? '录制中...' : '开始录制' }}
          </button>
          <button class="secondary" @click="pickFile">上传文件</button>
        </div>
        <audio v-if="audioUrl" :src="audioUrl" controls />
      </div>

      <div class="step" :class="{ active: currentStep === 2 }">
        <h4>② 预览效果</h4>
        <p class="desc">系统将提取音色特征</p>
        <button :disabled="!audioUrl" @click="preview">生成预览</button>
      </div>

      <div class="step" :class="{ active: currentStep === 3 }">
        <h4>③ 保存音色</h4>
        <input v-model="voiceName" placeholder="输入音色名称" />
        <button :disabled="!voiceName" @click="save">确认保存</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const currentStep = ref(1)
const isRecording = ref(false)
const audioUrl = ref('')
const voiceName = ref('')

function startRecording() {
  isRecording.value = true
  // TODO: Phase 3 集成 MediaRecorder 或 bridge.dll 录音
  setTimeout(() => {
    isRecording.value = false
    currentStep.value = 2
  }, 3000)
}

function pickFile() {
  // TODO: 文件选择器
}

function preview() {
  currentStep.value = 3
}

function save() {
  // TODO: 调用 GPT-SoVITS 音色注册 API
}
</script>

<style scoped>
.voice-clone {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.steps {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.step {
  opacity: 0.4;
  transition: opacity 0.2s;
}
.step.active {
  opacity: 1;
}
.step h4 {
  margin: 0 0 6px 0;
  font-size: 14px;
}
.desc {
  margin: 0 0 10px 0;
  font-size: 12px;
  color: #888;
}
.actions {
  display: flex;
  gap: 10px;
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
  width: 200px;
}
audio {
  margin-top: 10px;
  width: 100%;
  max-width: 300px;
}
</style>
