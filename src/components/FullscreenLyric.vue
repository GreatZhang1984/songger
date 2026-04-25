<template>
  <div class="fullscreen-lyric" @dblclick="$emit('exit')">
    <div class="bg-blur" />
    <div class="content">
      <LyricDisplay
        :lrc-text="lrcText"
        :current-time-ms="currentTimeMs"
      />
    </div>
    <div class="hint">双击或按 ESC 退出全屏</div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import LyricDisplay from './LyricDisplay.vue'

defineProps<{
  lrcText: string
  currentTimeMs: number
}>()

const emit = defineEmits(['exit'])

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    emit('exit')
  }
}

onMounted(() => {
  document.addEventListener('keydown', onKeyDown)
})

onUnmounted(() => {
  document.removeEventListener('keydown', onKeyDown)
})
</script>

<style scoped>
.fullscreen-lyric {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #0a0a0c;
  cursor: pointer;
}
.bg-blur {
  position: absolute;
  inset: -20px;
  background: radial-gradient(circle at 50% 50%, #1a1a2e 0%, #0a0a0c 70%);
  filter: blur(40px);
  opacity: 0.6;
}
.content {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 900px;
}
.content :deep(.lyric-line) {
  font-size: 32px;
}
.content :deep(.lyric-line.active) {
  font-size: 40px;
}
.hint {
  position: absolute;
  bottom: 40px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 12px;
  color: #444;
  opacity: 0;
  transition: opacity 0.3s;
}
.fullscreen-lyric:hover .hint {
  opacity: 1;
}
</style>
