<template>
  <div class="pitch-control">
    <div class="field">
      <label>修音强度</label>
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        :value="intensity"
        @input="onIntensityChange"
      />
      <span>{{ intensity.toFixed(2) }}</span>
    </div>
    <div class="field">
      <label>音阶类型</label>
      <select :value="scaleType" @change="onScaleTypeChange">
        <option :value="0">半音阶（自由）</option>
        <option :value="1">C 大调</option>
        <option :value="2">A 小调</option>
        <option :value="3">自定义</option>
      </select>
    </div>
    <div v-if="scaleType === 3" class="custom-scale">
      <label>自定义音阶</label>
      <div class="notes">
        <button
          v-for="(active, i) in customNotes"
          :key="i"
          :class="{ active }"
          @click="toggleNote(i)"
        >
          {{ noteNames[i] }}
        </button>
      </div>
    </div>
    <div class="field">
      <label>移调（半音）</label>
      <input
        type="range"
        min="-12"
        max="12"
        step="1"
        :value="transpose"
        @input="onTransposeChange"
      />
      <span>{{ transpose > 0 ? '+' + transpose : transpose }}</span>
    </div>
    <div v-if="pitchInfo && pitchInfo.detectedHz > 0" class="pitch-info">
      <span>检测: {{ pitchInfo.detectedHz.toFixed(1) }} Hz</span>
      <span>目标: {{ pitchInfo.targetHz.toFixed(1) }} Hz</span>
      <span>偏差: {{ pitchInfo.deviationCents.toFixed(0) }} ct</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
  intensity: number
  scaleType: number
  transpose: number
  pitchInfo?: {
    detectedHz: number
    targetHz: number
    deviationCents: number
  }
}>()

const emit = defineEmits<{
  (e: 'update:intensity', v: number): void
  (e: 'update:scaleType', v: number): void
  (e: 'update:transpose', v: number): void
  (e: 'update:customNotes', v: boolean[]): void
}>()

const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const customNotes = ref<boolean[]>([true, false, true, false, true, true, false, true, false, true, false, true])

function onIntensityChange(e: Event) {
  const v = parseFloat((e.target as HTMLInputElement).value)
  emit('update:intensity', v)
}

function onScaleTypeChange(e: Event) {
  const v = parseInt((e.target as HTMLSelectElement).value)
  emit('update:scaleType', v)
}

function onTransposeChange(e: Event) {
  const v = parseInt((e.target as HTMLInputElement).value)
  emit('update:transpose', v)
}

function toggleNote(i: number) {
  customNotes.value[i] = !customNotes.value[i]
  emit('update:customNotes', [...customNotes.value])
}

watch(() => props.scaleType, (v) => {
  if (v === 1) {
    // C Major
    customNotes.value = [true, false, true, false, true, true, false, true, false, true, false, true]
  } else if (v === 2) {
    // A Minor
    customNotes.value = [true, false, true, true, false, true, false, true, true, false, true, false]
  }
})
</script>

<style scoped>
.pitch-control {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.field {
  display: flex;
  align-items: center;
  gap: 10px;
}
.field label {
  width: 80px;
  font-size: 12px;
  color: #888;
  flex-shrink: 0;
}
.field input[type="range"] {
  flex: 1;
}
.field select {
  flex: 1;
  background: #252529;
  color: #e8e8ec;
  border: 1px solid #3a3a3e;
  border-radius: 6px;
  padding: 6px 10px;
  font-size: 13px;
  outline: none;
}
.field span {
  width: 40px;
  font-size: 12px;
  color: #aaa;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.custom-scale {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.custom-scale label {
  font-size: 12px;
  color: #888;
}
.notes {
  display: flex;
  gap: 4px;
}
.notes button {
  width: 28px;
  height: 28px;
  background: #252529;
  color: #666;
  border: 1px solid #3a3a3e;
  border-radius: 4px;
  font-size: 11px;
  cursor: pointer;
  padding: 0;
}
.notes button.active {
  background: #2d6cdf;
  color: #fff;
  border-color: #2d6cdf;
}
.pitch-info {
  display: flex;
  gap: 12px;
  font-size: 11px;
  color: #666;
}
</style>
