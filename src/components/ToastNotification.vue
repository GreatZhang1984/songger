<template>
  <TransitionGroup name="toast" tag="div" class="toast-container">
    <div
      v-for="toast in toasts"
      :key="toast.id"
      class="toast"
      :class="toast.type"
    >
      <span class="message">{{ toast.message }}</span>
      <button v-if="toast.action" class="action" @click="toast.action.handler">
        {{ toast.action.label }}
      </button>
      <button class="close" @click="remove(toast.id)">×</button>
    </div>
  </TransitionGroup>
</template>

<script setup lang="ts">
import { ref } from 'vue'

export interface Toast {
  id: number
  type: 'info' | 'success' | 'warn' | 'error'
  message: string
  action?: { label: string; handler: () => void }
  duration: number
}

const toasts = ref<Toast[]>([])
let idCounter = 0

function show(message: string, type: Toast['type'] = 'info', duration = 4000, action?: Toast['action']) {
  const id = ++idCounter
  toasts.value.push({ id, type, message, action, duration })
  setTimeout(() => remove(id), duration)
}

function remove(id: number) {
  toasts.value = toasts.value.filter(t => t.id !== id)
}

// 全局暴露
(window as any).$toast = { show, remove }

defineExpose({ show, remove })
</script>

<style scoped>
.toast-container {
  position: fixed;
  top: 20px;
  right: 20px;
  z-index: 9999;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.toast {
  display: flex;
  align-items: center;
  gap: 12px;
  background: #1a1a1e;
  border: 1px solid #2a2a2e;
  border-radius: 10px;
  padding: 14px 18px;
  min-width: 280px;
  max-width: 420px;
  box-shadow: 0 8px 24px rgba(0,0,0,0.4);
  font-size: 13px;
}
.toast.info { border-left: 3px solid #2d6cdf; }
.toast.success { border-left: 3px solid #44ff44; }
.toast.warn { border-left: 3px solid #ffaa00; }
.toast.error { border-left: 3px solid #ff4444; }
.message {
  flex: 1;
  color: #e8e8ec;
}
.action {
  background: transparent;
  color: #2d6cdf;
  border: none;
  font-size: 13px;
  cursor: pointer;
  font-weight: 500;
}
.close {
  background: transparent;
  color: #666;
  border: none;
  font-size: 18px;
  cursor: pointer;
  line-height: 1;
}
.close:hover { color: #e8e8ec; }

.toast-enter-active,
.toast-leave-active {
  transition: all 0.3s ease;
}
.toast-enter-from {
  opacity: 0;
  transform: translateX(40px);
}
.toast-leave-to {
  opacity: 0;
  transform: translateX(40px);
}
</style>
