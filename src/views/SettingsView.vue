<template>
  <div class="settings">
    <header class="toolbar">
      <router-link to="/">← 返回</router-link>
      <h1>设置</h1>
    </header>
    <main class="content">
      <section class="panel">
        <h2>音频</h2>
        <div class="field">
          <label>修音强度</label>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            :value="config.pitch?.intensity ?? 0.5"
            @input="updatePitch('intensity', +($event.target as HTMLInputElement).value)"
          />
          <span>{{ (config.pitch?.intensity ?? 0.5).toFixed(2) }}</span>
        </div>
        <div class="field">
          <label>移调（半音）</label>
          <input
            type="range"
            min="-12"
            max="12"
            step="1"
            :value="config.pitch?.transpose ?? 0"
            @input="updatePitch('transpose', +($event.target as HTMLInputElement).value)"
          />
          <span>{{ config.pitch?.transpose ?? 0 }}</span>
        </div>
      </section>

      <section class="panel">
        <h2>AI</h2>
        <div class="field">
          <label>启用 GPU</label>
          <input
            type="checkbox"
            :checked="config.ai?.gpuEnabled ?? true"
            @change="updateAI('gpuEnabled', ($event.target as HTMLInputElement).checked)"
          />
        </div>
        <div class="field">
          <label>半精度推理（float16）</label>
          <input
            type="checkbox"
            :checked="config.ai?.float16 ?? true"
            @change="updateAI('float16', ($event.target as HTMLInputElement).checked)"
          />
        </div>
      </section>

      <section class="panel">
        <h2>歌词</h2>
        <div class="field">
          <label>时间偏移（ms）</label>
          <input
            type="range"
            min="-500"
            max="500"
            step="10"
            :value="config.lyric?.offsetMs ?? 0"
            @input="updateLyric('offsetMs', +($event.target as HTMLInputElement).value)"
          />
          <span>{{ config.lyric?.offsetMs ?? 0 }} ms</span>
        </div>
      </section>

      <section class="panel wide">
        <h2>诊断</h2>
        <div class="diagnostics">
          <div class="diag-row">
            <span>应用数据路径</span>
            <code>{{ appDataPath }}</code>
          </div>
          <div class="diag-row">
            <span>日志路径</span>
            <code>{{ logsPath }}</code>
          </div>
          <div class="diag-row">
            <span>运行时间</span>
            <span>{{ uptimeText }}</span>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import type { SonggerConfig } from '@/types/app'

const config = ref<Partial<SonggerConfig>>({})
const appDataPath = ref('')
const logsPath = ref('')
const uptimeMs = ref(0)

const uptimeText = computed(() => {
  const s = Math.floor(uptimeMs.value / 1000)
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  return `${h}h ${m % 60}m ${s % 60}s`
})

onMounted(async () => {
  config.value = await window.electronAPI.getConfig() as SonggerConfig
  appDataPath.value = await window.electronAPI.getAppDataPath()
  logsPath.value = await window.electronAPI.getLogsPath()

  setInterval(async () => {
    uptimeMs.value += 1000
  }, 1000)
})

async function updatePitch(key: 'intensity' | 'scaleType' | 'transpose', value: number) {
  const pitch = { ...(config.value.pitch ?? { intensity: 0.5, scaleType: 0, transpose: 0 }), [key]: value }
  config.value = { ...config.value, pitch }
  await window.electronAPI.setConfig('pitch', pitch)
}

async function updateAI(key: 'gpuEnabled' | 'float16' | 'maxVramGB', value: boolean | number) {
  const ai = { ...(config.value.ai ?? { gpuEnabled: true, float16: true, maxVramGB: 12 }), [key]: value }
  config.value = { ...config.value, ai }
  await window.electronAPI.setConfig('ai', ai)
}

async function updateLyric(key: 'offsetMs' | 'sourcePriority', value: unknown) {
  const lyric = { ...(config.value.lyric ?? { offsetMs: 0, sourcePriority: ['lrclib', 'netease', 'manual'] }), [key]: value }
  config.value = { ...config.value, lyric }
  await window.electronAPI.setConfig('lyric', lyric)
}
</script>

<style scoped>
.settings {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.toolbar {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 24px;
  border-bottom: 1px solid #2a2a2e;
}
.toolbar a {
  color: #888;
  text-decoration: none;
  font-size: 14px;
}
.toolbar h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.content {
  flex: 1;
  padding: 24px;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px;
  overflow-y: auto;
}
.panel {
  background: #1a1a1e;
  border-radius: 12px;
  padding: 20px;
}
.panel.wide {
  grid-column: span 2;
}
.panel h2 {
  margin: 0 0 16px 0;
  font-size: 16px;
  font-weight: 500;
}
.field {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.field label {
  width: 120px;
  font-size: 13px;
  color: #888;
}
.field input[type="range"] {
  flex: 1;
}
.field span {
  width: 50px;
  font-size: 13px;
  color: #aaa;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.diagnostics {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.diag-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
}
.diag-row code {
  background: #252529;
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 12px;
  color: #aaa;
  max-width: 400px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
