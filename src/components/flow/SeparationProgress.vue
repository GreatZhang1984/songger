<template>
  <div class="separation-progress">
    <div class="header">
      <h3>人声分离</h3>
      <span class="status" :class="status">{{ statusText }}</span>
    </div>
    <div class="progress-bar">
      <div class="fill" :style="{ width: `${progress}%` }" />
    </div>
    <p class="detail">{{ detail }}</p>
    <div class="actions" v-if="status === 'running'">
      <button class="danger" @click="$emit('cancel')">取消</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  status: 'idle' | 'running' | 'done' | 'error'
  progress: number // 0-100
  detail?: string
}>()

const statusText = computed(() => ({
  idle: '等待中',
  running: '分离中...',
  done: '已完成',
  error: '失败'
})[props.status])

defineEmits(['cancel'])
</script>

<style scoped>
.separation-progress {
  background: #1a1a1e;
  border-radius: 12px;
  padding: 20px;
}
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}
h3 {
  margin: 0;
  font-size: 15px;
}
.status {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 4px;
}
.status.idle { background: #333; color: #888; }
.status.running { background: #3a3a1e; color: #ffaa00; }
.status.done { background: #1a3a1e; color: #44ff44; }
.status.error { background: #3a1a1e; color: #ff4444; }
.progress-bar {
  height: 6px;
  background: #252529;
  border-radius: 3px;
  overflow: hidden;
}
.fill {
  height: 100%;
  background: linear-gradient(90deg, #2d6cdf, #5a9eff);
  border-radius: 3px;
  transition: width 0.3s ease;
}
.detail {
  margin: 10px 0 0 0;
  font-size: 12px;
  color: #666;
}
.actions {
  margin-top: 12px;
}
.danger {
  background: #3a1a1e;
  color: #ff4444;
  border: 1px solid #5a1a1e;
  border-radius: 6px;
  padding: 6px 14px;
  font-size: 13px;
  cursor: pointer;
}
</style>
