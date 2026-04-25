<template>
  <div class="device-selector">
    <div class="row">
      <label>输入设备（麦克风）</label>
      <select :value="audioStore.inputDeviceId" @change="onInputChange">
        <option :value="-1">请选择...</option>
        <option v-for="d in inputDevices" :key="d.id" :value="d.id">
          {{ d.name }}
        </option>
      </select>
    </div>
    <div class="row">
      <label>输出设备（VB-Cable）</label>
      <select :value="audioStore.outputDeviceId" @change="onOutputChange">
        <option :value="-1">请选择...</option>
        <option v-for="d in outputDevices" :key="d.id" :value="d.id">
          {{ d.name }}
        </option>
      </select>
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

async function onInputChange(e: Event) {
  const id = Number((e.target as HTMLSelectElement).value)
  audioStore.inputDeviceId = id
  await window.electronAPI.selectDevice('input', id)
}

async function onOutputChange(e: Event) {
  const id = Number((e.target as HTMLSelectElement).value)
  audioStore.outputDeviceId = id
  await window.electronAPI.selectDevice('output', id)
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
