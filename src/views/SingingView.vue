<template>
  <div class="singing">
    <header class="toolbar">
      <router-link to="/">← 返回</router-link>
      <h1>{{ modeText }}</h1>
      <div class="mode-switch">
        <button :class="{ active: mode === 'cover' }" @click="mode = 'cover'">AI 代唱</button>
        <button :class="{ active: mode === 'follow' }" @click="mode = 'follow'">AI 跟唱</button>
        <button :class="{ active: mode === 'live' }" @click="mode = 'live'">纯修音直播</button>
      </div>
    </header>

    <main class="content">
      <!-- 步骤 1: 导入歌曲 -->
      <section class="panel wide" v-if="!currentProject">
        <h2>导入歌曲</h2>
        <SongImporter @import="onImport" />
      </section>

      <!-- 步骤 2: 人声分离 -->
      <section class="panel wide" v-if="currentProject && !currentProject.noVocalsPath">
        <h2>处理中</h2>
        <SeparationProgress
          :status="separationStatus"
          :progress="projectStore.separationProgress"
          detail="使用 Demucs 分离人声与伴奏..."
          @cancel="onCancelSeparation"
        />
      </section>

      <!-- 步骤 3: 歌词获取 -->
      <section class="panel wide" v-if="currentProject?.noVocalsPath && !lyricsStore.rawLrc">
        <h2>获取歌词</h2>
        <div class="lyric-fetch">
          <input v-model="artist" placeholder="歌手" />
          <input v-model="title" placeholder="歌名" />
          <button :disabled="lyricsStore.isLoading || !artist || !title" @click="fetchLyric">
            {{ lyricsStore.isLoading ? '获取中...' : '自动获取' }}
          </button>
          <button class="secondary" @click="importLrc">导入 LRC</button>
        </div>
        <p v-if="lyricsStore.source" class="source-info">
          来源: {{ lyricsStore.source }}
        </p>
      </section>

      <!-- 步骤 4: 音色克隆（代唱模式） -->
      <section class="panel wide" v-if="mode === 'cover' && lyricsStore.rawLrc">
        <h2>音色克隆</h2>
        <VoiceCloneWizard />
      </section>

      <!-- 步骤 5: 主界面 -->
      <template v-if="isReady">
        <section class="panel wide main-stage" @dblclick="showFullscreen = true">
          <LyricDisplay />
        </section>
        <section class="panel wide controls-panel">
          <div class="playback-controls">
            <button class="primary" @click="togglePlay">
              {{ isPlaying ? '⏸ 暂停' : '▶ 播放' }}
            </button>
            <button class="danger" @click="toggleLive" v-if="mode !== 'cover'">
              {{ isLive ? '🔴 停止直播' : '⏺ 开启直播' }}
            </button>
            <button class="secondary" @click="reset">重置</button>
          </div>
          <div class="track-mixer">
            <div class="track" v-for="(vol, idx) in audioStore.trackVolumes" :key="idx">
              <label>{{ trackLabels[idx] }}</label>
              <input
                type="range"
                min="0"
                max="2"
                step="0.05"
                :value="vol"
                @input="audioStore.setTrackVolume(idx, +($event.target as HTMLInputElement).value)"
              />
              <span>{{ (vol * 100).toFixed(0) }}%</span>
            </div>
          </div>
        </section>
      </template>
    </main>

    <FullscreenLyric
      v-if="showFullscreen"
      :lrc-text="lyricsStore.rawLrc"
      :current-time-ms="lyricsStore.currentTimeMs"
      @exit="showFullscreen = false"
    />

    <ToastNotification ref="toastRef" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useAudioStore } from '@/stores/audioStore'
import { useProjectStore } from '@/stores/projectStore'
import { useLyricsStore } from '@/stores/lyricsStore'
import SongImporter from '@/components/flow/SongImporter.vue'
import SeparationProgress from '@/components/flow/SeparationProgress.vue'
import VoiceCloneWizard from '@/components/flow/VoiceCloneWizard.vue'
import LyricDisplay from '@/components/LyricDisplay.vue'
import FullscreenLyric from '@/components/FullscreenLyric.vue'
import ToastNotification from '@/components/ToastNotification.vue'

type Mode = 'cover' | 'follow' | 'live'

const mode = ref<Mode>('cover')
const audioStore = useAudioStore()
const projectStore = useProjectStore()
const lyricsStore = useLyricsStore()

const separationStatus = ref<'idle' | 'running' | 'done' | 'error'>('idle')
const artist = ref('')
const title = ref('')
const isPlaying = ref(false)
const isLive = ref(false)
const showFullscreen = ref(false)
const toastRef = ref<InstanceType<typeof ToastNotification>>()

const trackLabels = ['修音人声', '伴奏', 'AI跟唱']

const modeText = computed(() => ({
  cover: 'AI 代唱',
  follow: 'AI 跟唱',
  live: '纯修音直播'
})[mode.value])

const currentProject = computed(() => projectStore.currentProject)
const isReady = computed(() => {
  const p = currentProject.value
  return p && p.noVocalsPath && lyricsStore.rawLrc
})

// 模拟播放时钟（Phase 2 替换为 PortAudio 硬件时钟 IPC）
let playTimer: ReturnType<typeof setInterval> | null = null

function startClock() {
  if (playTimer) return
  playTimer = setInterval(() => {
    lyricsStore.currentTimeMs += 100
  }, 100)
}

function stopClock() {
  if (playTimer) {
    clearInterval(playTimer)
    playTimer = null
  }
}

async function onImport(filePath: string) {
  try {
    separationStatus.value = 'running'
    await projectStore.importSong(filePath)
    toastRef.value?.show('歌曲导入成功，开始分离人声...', 'success')

    // TODO: Phase 3 启动真实的 Demucs 分离
    // 模拟分离完成
    setTimeout(() => {
      projectStore.updateProjectField(projectStore.currentProjectId!, 'noVocalsPath', 'mock/no_vocals.wav')
      projectStore.updateProjectField(projectStore.currentProjectId!, 'vocalsPath', 'mock/vocals.wav')
      projectStore.updateProjectStatus(projectStore.currentProjectId!, 'ready')
      separationStatus.value = 'done'
      toastRef.value?.show('人声分离完成', 'success')
    }, 3000)
  } catch (e: any) {
    separationStatus.value = 'error'
    toastRef.value?.show(e.message || '导入失败', 'error')
  }
}

function onCancelSeparation() {
  separationStatus.value = 'idle'
  toastRef.value?.show('已取消分离', 'info')
}

async function fetchLyric() {
  if (!artist.value || !title.value) return
  const ok = await lyricsStore.fetchLyric(artist.value, title.value)
  if (ok) {
    toastRef.value?.show('歌词获取成功', 'success')
  } else {
    toastRef.value?.show('自动获取歌词失败，请手动导入', 'warn')
  }
}

async function importLrc() {
  // TODO: 打开系统文件选择器
  toastRef.value?.show('请使用文件选择器导入 LRC 文件', 'info')
}

function togglePlay() {
  isPlaying.value = !isPlaying.value
  if (isPlaying.value) {
    startClock()
  } else {
    stopClock()
  }
}

function toggleLive() {
  isLive.value = !isLive.value
  if (isLive.value && !isPlaying.value) {
    isPlaying.value = true
    startClock()
  }
  toastRef.value?.show(isLive.value ? '直播已开启' : '直播已停止', 'info')
}

function reset() {
  stopClock()
  isPlaying.value = false
  isLive.value = false
  lyricsStore.currentTimeMs = 0
  projectStore.currentProjectId = null
  lyricsStore.clear()
}

onMounted(() => {
  // 监听音频时钟（Phase 2 真实实现）
  // window.electronAPI.onAudioTick((posMs: number) => {
  //   lyricsStore.currentTimeMs = posMs
  // })
})

onUnmounted(() => {
  stopClock()
})
</script>

<style scoped>
.singing {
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
  flex: 1;
}
.mode-switch {
  display: flex;
  gap: 6px;
}
.mode-switch button {
  background: #252529;
  color: #888;
  border: 1px solid #3a3a3e;
  border-radius: 6px;
  padding: 6px 14px;
  font-size: 13px;
  cursor: pointer;
}
.mode-switch button.active {
  background: #2d6cdf;
  color: #fff;
  border-color: #2d6cdf;
}
.content {
  flex: 1;
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  overflow-y: auto;
}
.panel {
  background: #1a1a1e;
  border-radius: 12px;
  padding: 20px;
}
.panel h2 {
  margin: 0 0 16px 0;
  font-size: 16px;
  font-weight: 500;
}
.lyric-fetch {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
}
.lyric-fetch input {
  background: #252529;
  color: #e8e8ec;
  border: 1px solid #3a3a3e;
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 14px;
  outline: none;
}
.lyric-fetch button {
  background: #2d6cdf;
  color: #fff;
  border: none;
  border-radius: 6px;
  padding: 8px 16px;
  font-size: 13px;
  cursor: pointer;
}
.lyric-fetch button:disabled {
  background: #333;
  color: #666;
  cursor: not-allowed;
}
.lyric-fetch button.secondary {
  background: #2a2a2e;
  border: 1px solid #3a3a3e;
}
.source-info {
  font-size: 12px;
  color: #666;
  margin: 8px 0 0 0;
}
.main-stage {
  display: flex;
  flex-direction: column;
  align-items: center;
  cursor: pointer;
  min-height: 300px;
}
.main-stage:hover {
  background: #1e1e22;
}
.controls-panel {
  display: flex;
  gap: 24px;
  align-items: center;
}
.playback-controls {
  display: flex;
  gap: 10px;
}
button.primary {
  background: #2d6cdf;
  color: #fff;
  border: none;
  border-radius: 8px;
  padding: 10px 24px;
  font-size: 14px;
  cursor: pointer;
}
button.danger {
  background: #3a1a1e;
  color: #ff4444;
  border: 1px solid #5a1a1e;
  border-radius: 8px;
  padding: 10px 24px;
  font-size: 14px;
  cursor: pointer;
}
button.secondary {
  background: #2a2a2e;
  color: #888;
  border: 1px solid #3a3a3e;
  border-radius: 8px;
  padding: 10px 24px;
  font-size: 14px;
  cursor: pointer;
}
.track-mixer {
  display: flex;
  gap: 20px;
  flex: 1;
}
.track {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
}
.track label {
  font-size: 12px;
  color: #888;
}
.track input[type="range"] {
  width: 100%;
}
.track span {
  font-size: 12px;
  color: #aaa;
  text-align: right;
}
</style>
