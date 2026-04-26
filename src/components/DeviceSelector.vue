<template>
  <div class="device-selector">
    <div class="row">
      <label>输入设备（麦克风）</label>
      <select :value="audioStore.inputDeviceId" @change="onInputChange">
        <option :value="-1">请选择...</option>
        <option v-for="d in inputDevices" :key="d.id" :value="d.id">
          {{ d.name }} {{ d.isDefaultInput ? '(默认)' : '' }}
        </option>
      </select>
    </div>
    <div class="row">
      <label>输出设备（扬声器/耳机）</label>
      <select :value="audioStore.outputDeviceId" @change="onOutputChange">
        <option :value="-1">请选择...</option>
        <option v-for="d in outputDevices" :key="d.id" :value="d.id">
          {{ d.name }} {{ d.isDefaultOutput ? '(默认)' : '' }}
        </option>
      </select>
    </div>
    <div class="row exclusive">
      <label class="checkbox">
        <input
          type="checkbox"
          :checked="audioStore.wasapiExclusive"
          @change="audioStore.setWasapiExclusive(($event.target as HTMLInputElement).checked)"
        />
        WASAPI 独占模式（更低延迟）
      </label>
    </div>
    <div v-if="stats" class="stats">
      <span>延迟: {{ stats.totalLatencyMs.toFixed(1) }} ms</span>
      <span v-if="stats.xrunCount > 0" class="xrun">XRUN: {{ stats.xrunCount }}</span>
      <span>采样率: {{ stats.sampleRate }} Hz</span>
    </div>
    <button class="refresh-btn" @click="audioStore.loadDevices()">
      刷新设备
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useAudioStore } from '@/stores/audioStore'

const audioStore = useAudioStore()

const inputDevices = computed(() => audioStore.devices.filter(d => d.maxInputChannels > 0))
const outputDevices = computed(() => audioStore.devices.filter(d => d.maxOutputChannels > 0))
const stats = computed(() => audioStore.audioStats)

async function onInputChange(e: Event) {
  const id = Number((e.target as HTMLSelectElement).value)
  await audioStore.selectDevice('input', id)
}

async function onOutputChange(e: Event) {
  const id = Number((e.target as HTMLSelectElement).value)
  await audioStore.selectDevice('output', id)
}
</script>

<style scoped>
.device-selector {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
label {
  font-size: 13px;
  color: #888;
}
select {
  background: #252529;
  color: #e8e8ec;
  border: 1px solid #3a3a3e;
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 14px;
  outline: none;
}
select:focus {
  border-color: #2d6cdf;
}
.exclusive .checkbox {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 13px;
  color: #aaa;
}
.exclusive input[type="checkbox"] {
  width: 16px;
  height: 16px;
  accent-color: #2d6cdf;
}
.stats {
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: #666;
}
.stats .xrun {
  color: #ff4444;
}
.refresh-btn {
  align-self: flex-start;
  background: #2a2a2e;
  color: #888;
  border: 1px solid #3a3a3e;
  border-radius: 6px;
  padding: 6px 14px;
  font-size: 13px;
  cursor: pointer;
}
.refresh-btn:hover {
  background: #333337;
  color: #e8e8ec;
}
</style>
