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
import { ref, onMounted, onUnmounted } from 'vue'

// const props = defineProps<{
//   trackCount?: number
// }>()

const labels = ['人声', '伴奏', 'AI跟唱']
const levels = ref([-60, -60, -60]) // dBFS

let animId = 0

function update() {
  // TODO: Phase 2 从 bridge.dll 读取 RMS 音量
  // 当前为模拟动画
  levels.value = levels.value.map(l => {
    const target = -40 + Math.random() * 20
    return l + (target - l) * 0.15
  })
  animId = requestAnimationFrame(update)
}

onMounted(() => {
  animId = requestAnimationFrame(update)
})

onUnmounted(() => {
  cancelAnimationFrame(animId)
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
