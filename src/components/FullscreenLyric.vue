<template>
  <div class="fullscreen-lyric" @dblclick="$emit('exit')">
    <!-- Animated background -->
    <div class="bg-animated">
      <div class="orb orb-1" />
      <div class="orb orb-2" />
      <div class="orb orb-3" />
    </div>
    <div class="bg-overlay" />

    <!-- Top bar with song info -->
    <div class="top-bar">
      <span class="mode-badge">{{ modeText }}</span>
    </div>

    <!-- Main lyric display -->
    <div class="content">
      <LyricDisplay
        :lrc-text="lrcText"
        :current-time-ms="currentTimeMs"
      />
    </div>

    <!-- Bottom controls -->
    <div class="bottom-bar">
      <div class="progress-hint">
        双击或按 ESC 退出全屏
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import LyricDisplay from './LyricDisplay.vue'

defineProps<{
  lrcText: string
  currentTimeMs: number
  modeText?: string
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
  flex-direction: column;
  background: #0a0a0c;
  cursor: pointer;
  overflow: hidden;
}

/* Animated background orbs */
.bg-animated {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.orb {
  position: absolute;
  border-radius: 50%;
  filter: blur(80px);
  opacity: 0.15;
  animation: float 20s infinite ease-in-out;
}
.orb-1 {
  width: 400px;
  height: 400px;
  background: #2d6cdf;
  top: -100px;
  left: -100px;
  animation-delay: 0s;
}
.orb-2 {
  width: 300px;
  height: 300px;
  background: #ff6b6b;
  bottom: -50px;
  right: -50px;
  animation-delay: -7s;
}
.orb-3 {
  width: 250px;
  height: 250px;
  background: #5a9eff;
  top: 50%;
  left: 50%;
  animation-delay: -14s;
}
@keyframes float {
  0%, 100% { transform: translate(0, 0) scale(1); }
  33% { transform: translate(60px, -40px) scale(1.1); }
  66% { transform: translate(-40px, 30px) scale(0.9); }
}

.bg-overlay {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 50%, transparent 0%, #0a0a0c 80%);
  pointer-events: none;
}

.top-bar {
  position: relative;
  z-index: 1;
  padding: 24px 40px;
  display: flex;
  justify-content: center;
}
.mode-badge {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.4);
  padding: 6px 16px;
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
}

.content {
  position: relative;
  z-index: 1;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 60px;
}
.content :deep(.lyric-line.prev) {
  font-size: 24px;
}
.content :deep(.lyric-line.current) {
  font-size: 56px;
  font-weight: 700;
  line-height: 1.4;
}
.content :deep(.lyric-line.next) {
  font-size: 24px;
}

.bottom-bar {
  position: relative;
  z-index: 1;
  padding: 24px 40px;
  display: flex;
  justify-content: center;
}
.progress-hint {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.2);
  opacity: 0;
  transition: opacity 0.3s;
}
.fullscreen-lyric:hover .progress-hint {
  opacity: 1;
}
</style>
