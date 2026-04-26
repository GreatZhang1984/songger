<template>
  <div class="vu-meter">
    <div class="track" v-for="(level, idx) in levels" :key="idx">
      <span class="label">{{ labels[idx] }}</span>
      <div class="bar-bg">
        <div
          class="bar-fill"
          :style="{ width: `${Math.min(100, Math.max(0, (level + 60) / 60 * 100))}%` }"
          :class="{ peak: level > -3 }"
        />
      </div>
      <span class="db">{{ level > -99 ? level.toFixed(1) : '-∞' }} dB</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useAudioStore } from '@/stores/audioStore'

const audioStore = useAudioStore()

const labels = ['人声', '伴奏', 'AI跟唱']

const levels = computed(() => audioStore.rmsLevels)

onMounted(() => {
  audioStore.setupRmsListener()
})
</script>

<style scoped>
.vu-meter {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.track {
  display: flex;
  align-items: center;
  gap: 10px;
}
.label {
  width: 56px;
  font-size: 12px;
  color: #888;
  text-align: right;
}
.bar-bg {
  flex: 1;
  height: 8px;
  background: #252529;
  border-radius: 4px;
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #2d6cdf, #5a9eff);
  border-radius: 4px;
  transition: width 0.05s linear;
}
.bar-fill.peak {
  background: linear-gradient(90deg, #ff4444, #ff8888);
}
.db {
  width: 64px;
  font-size: 12px;
  color: #666;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
</style>
