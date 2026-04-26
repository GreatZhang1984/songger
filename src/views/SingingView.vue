<template>
  <div class="singing">
    <header class="toolbar">
      <router-link to="/">← 返回</router-link>
      <h1>{{ modeText }}</h1>
      <div class="mode-switch">
        <button :class="{ active: mode === 'cover' }" :disabled="aiStore.isSwitchingMode || isLive" @click="switchMode('cover')">AI 代唱</button>
        <button :class="{ active: mode === 'follow' }" :disabled="aiStore.isSwitchingMode || isLive" @click="switchMode('follow')">AI 跟唱</button>
        <button :class="{ active: mode === 'live' }" :disabled="aiStore.isSwitchingMode || isLive" @click="switchMode('live')">纯修音直播</button>
        <span v-if="aiStore.isSwitchingMode" class="switching-hint">切换中...</span>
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
          :detail="separationDetail"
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
        <section class="panel wide audio-panel">
          <div class="audio-col">
            <h3>音频设备</h3>
            <DeviceSelector />
          </div>
          <div class="audio-col">
            <h3>电平表</h3>
            <VUMeter />
          </div>
        </section>
        <section class="panel wide controls-panel">
          <div class="col playback-col">
            <div class="playback-controls">
              <button class="primary" @click="togglePlay">
                {{ isPlaying ? '⏸ 暂停' : '▶ 播放' }}
              </button>
              <button class="danger" @click="toggleLive" v-if="mode !== 'cover'">
                {{ isLive ? '🔴 停止直播' : '⏺ 开启直播' }}
              </button>
              <button :class="audioStore.aiCoverEnabled ? 'danger' : 'secondary'" @click="toggleAiCover">
                {{ audioStore.aiCoverEnabled ? '🎙 AI 跟唱中' : '🎙 AI 跟唱' }}
              </button>
              <button class="secondary" @click="reset">重置</button>
            </div>
            <div class="offset-control">
              <label>歌词偏移</label>
              <input
                type="range"
                min="-500"
                max="500"
                step="10"
                :value="lyricsStore.offsetMs"
                @input="lyricsStore.setOffset(+($event.target as HTMLInputElement).value)"
              />
              <span>{{ lyricsStore.offsetMs > 0 ? '+' : '' }}{{ lyricsStore.offsetMs }}ms</span>
            </div>
          </div>
          <div class="col mixer-col">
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
          <div class="col pitch-col">
            <PitchControl
              v-model:intensity="audioStore.pitchIntensity"
              v-model:scale-type="audioStore.pitchScaleType"
              v-model:transpose="audioStore.pitchTranspose"
              :pitch-info="currentPitchInfo"
            />
          </div>
        </section>
      </template>
    </main>

    <FullscreenLyric
      v-if="showFullscreen"
      :lrc-text="lyricsStore.rawLrc"
      :current-time-ms="lyricsStore.currentTimeMs"
      :mode-text="modeText"
      @exit="showFullscreen = false"
    />

    <ToastNotification ref="toastRef" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useAudioStore } from '@/stores/audioStore'
import { useProjectStore } from '@/stores/projectStore'
import { useLyricsStore } from '@/stores/lyricsStore'
import { useAIStore } from '@/stores/aiStore'
import SongImporter from '@/components/flow/SongImporter.vue'
import SeparationProgress from '@/components/flow/SeparationProgress.vue'
import VoiceCloneWizard from '@/components/flow/VoiceCloneWizard.vue'
import LyricDisplay from '@/components/LyricDisplay.vue'
import FullscreenLyric from '@/components/FullscreenLyric.vue'
import ToastNotification from '@/components/ToastNotification.vue'
import DeviceSelector from '@/components/DeviceSelector.vue'
import VUMeter from '@/components/VUMeter.vue'
import PitchControl from '@/components/PitchControl.vue'

type Mode = 'cover' | 'follow' | 'live'

const mode = ref<Mode>('cover')
const audioStore = useAudioStore()
const projectStore = useProjectStore()
const lyricsStore = useLyricsStore()
const aiStore = useAIStore()

const separationStatus = ref<'idle' | 'running' | 'done' | 'error'>('idle')
const separationDetail = ref('使用 Demucs 分离人声与伴奏...')
const artist = ref('')
const title = ref('')
const isPlaying = ref(false)
const isLive = ref(false)
const showFullscreen = ref(false)
const toastRef = ref<InstanceType<typeof ToastNotification>>()

const trackLabels = ['修音人声', '伴奏', 'AI跟唱']

// Parse artist/title from songName like "歌手 - 歌名"
function parseSongInfo(songName: string): { artist: string, title: string } {
  const match = songName.match(/^(.+?)\s*[-–—]\s*(.+)$/)
  if (match) {
    return { artist: match[1].trim(), title: match[2].trim() }
  }
  return { artist: '', title: songName.trim() }
}

// Real-time pitch correction info from bridge.dll (TODO: wire via IPC)
const currentPitchInfo = ref({ detectedHz: 0, targetHz: 0, deviationCents: 0 })

// Lyric sync: interpolate between 16ms audio ticks at 60fps
// Subtracts PortAudio output latency so lyrics align to what the user hears, not what's enqueued
let lastPosMs = 0
let lastTickAt = 0
let rafId = 0

function lyricsRafLoop() {
  if (isPlaying.value) {
    const outputLatency = audioStore.audioStats?.outputLatencyMs ?? 0
    const elapsed = performance.now() - lastTickAt
    lyricsStore.currentTimeMs = Math.max(0, lastPosMs + elapsed - outputLatency)
  }
  rafId = requestAnimationFrame(lyricsRafLoop)
}

// Watch pitch params and sync to audio engine
watch(() => [audioStore.pitchIntensity, audioStore.pitchScaleType, audioStore.pitchTranspose], async ([intensity, scaleType, transpose]: number[]) => {
  if (audioStore.isRunning) {
    await audioStore.setPitchParams(intensity as number, scaleType as number, transpose as number)
  }
}, { immediate: false })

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

// Auto-fill artist/title when separation completes
watch(() => currentProject.value?.noVocalsPath, (hasPath, oldHasPath) => {
  if (hasPath && !oldHasPath && currentProject.value) {
    const info = parseSongInfo(currentProject.value.songName)
    if (!artist.value) artist.value = info.artist
    if (!title.value) title.value = info.title
  }
})

// Auto-start separation when opening an existing project that hasn't been separated yet.
// Fires immediately on mount (handles sync case) and again if project loads async.
// oldP guard ensures we only trigger on first project load, not on field updates.
watch(currentProject, async (p, oldP) => {
  if (!p || p.noVocalsPath || separationStatus.value !== 'idle') return
  if (!p.originalPath || oldP) return
  separationStatus.value = 'running'
  separationDetail.value = '使用 Demucs 分离人声与伴奏...'
  projectStore.separationProgress = 0
  try {
    const appDataPath = await window.electronAPI.getAppDataPath()
    const outputDir = appDataPath + '/projects/' + p.projectId
    await window.electronAPI.startSeparation(p.projectId, p.originalPath, outputDir)
  } catch (e: any) {
    separationStatus.value = 'error'
    separationDetail.value = e.message || '启动分离失败'
    toastRef.value?.show(e.message || '启动分离失败', 'error')
  }
}, { immediate: true })

// Listen to audio clock from main process (PortAudio hardware time)
onMounted(() => {
  audioStore.loadDevices()
  audioStore.setupRmsListener()
  audioStore.setupStatsListener()

  // Ensure project data is loaded if currentProjectId is set
  if (projectStore.currentProjectId && !currentProject.value) {
    window.electronAPI.getProject(projectStore.currentProjectId).then(project => {
      if (project) {
        projectStore.projects.push(project)
      }
    }).catch(() => {})
  }

  // If current project already has lyrics saved, auto-load them
  const p = currentProject.value
  if (p?.lrcPath && !lyricsStore.rawLrc) {
    lyricsStore.importLyric(p.lrcPath).catch(() => {})
  }
  // If current project already has accompaniment, auto-load it
  if (p?.noVocalsPath) {
    audioStore.loadAccompaniment(p.noVocalsPath).catch(() => {})
  }

  window.electronAPI.onAudioTick((posMs: number) => {
    lastPosMs = posMs
    lastTickAt = performance.now()
  })
  rafId = requestAnimationFrame(lyricsRafLoop)
  window.electronAPI.onSeparationProgress((data: { projectId: string, progress: number, done?: boolean, error?: string, noVocalsPath?: string, vocalsPath?: string }) => {
    if (data.projectId !== projectStore.currentProjectId) return
    if (data.error) {
      separationStatus.value = 'error'
      separationDetail.value = `错误: ${data.error}`
      projectStore.updateProjectStatus(data.projectId, 'error')
      toastRef.value?.show(`分离失败: ${data.error}`, 'error')
    } else if (data.done) {
      separationStatus.value = 'done'
      separationDetail.value = '人声分离完成'
      projectStore.separationProgress = 100
      projectStore.updateProjectField(data.projectId, 'noVocalsPath', data.noVocalsPath)
      projectStore.updateProjectField(data.projectId, 'vocalsPath', data.vocalsPath)
      projectStore.updateProjectStatus(data.projectId, 'ready')
      toastRef.value?.show('人声分离完成', 'success')
      // Load accompaniment into audio engine
      if (data.noVocalsPath) {
        audioStore.loadAccompaniment(data.noVocalsPath)
      }
    } else {
      projectStore.separationProgress = data.progress
    }
  })
})

onUnmounted(() => {
  cancelAnimationFrame(rafId)
  window.electronAPI.removeAllListeners('audio:tick')
  window.electronAPI.removeAllListeners('audio:rms-levels')
  window.electronAPI.removeAllListeners('audio:stats')
  window.electronAPI.removeAllListeners('ai:separation-progress')
  audioStore.stopAudio()
})

async function onImport(filePath: string) {
  try {
    separationStatus.value = 'running'
    separationDetail.value = '使用 Demucs 分离人声与伴奏...'
    projectStore.separationProgress = 0

    // Detect if file needs conversion (e.g. KGG / KGMA)
    const ext = filePath.split('.').pop()?.toLowerCase()
    let finalPath = filePath

    if (ext === 'kgg' || ext === 'kgma') {
      toastRef.value?.show(`检测到 ${ext.toUpperCase()} 格式，正在转换...`, 'info')
      const convertResult = await window.electronAPI.convertAudio(filePath)
      if (!convertResult.success) {
        separationStatus.value = 'error'
        separationDetail.value = convertResult.error || `${ext.toUpperCase()} 转换失败`
        toastRef.value?.show(convertResult.error || `${ext.toUpperCase()} 转换失败`, 'error')
        return
      }
      finalPath = convertResult.output
      toastRef.value?.show(`${ext.toUpperCase()} 转换成功`, 'success')
    }

    await projectStore.importSong(finalPath)
    toastRef.value?.show('歌曲导入成功，开始分离人声...', 'success')

    // Start real Demucs separation
    const project = projectStore.currentProject
    if (project) {
      const outputDir = await window.electronAPI.getAppDataPath() + '/projects/' + project.projectId
      await window.electronAPI.startSeparation(project.projectId, finalPath, outputDir)
    }
  } catch (e: any) {
    separationStatus.value = 'error'
    separationDetail.value = e.message || '导入失败'
    toastRef.value?.show(e.message || '导入失败', 'error')
  }
}

function onCancelSeparation() {
  const p = currentProject.value
  if (p) {
    window.electronAPI.cancelSeparation(p.projectId).catch(() => {})
  }
  separationStatus.value = 'idle'
  toastRef.value?.show('已取消分离', 'info')
}

async function fetchLyric() {
  if (!artist.value || !title.value) return
  const ok = await lyricsStore.fetchLyric(artist.value, title.value)
  if (ok) {
    toastRef.value?.show('歌词获取成功', 'success')
    // Save lyrics to project for persistence
    const p = currentProject.value
    if (p && lyricsStore.rawLrc) {
      await window.electronAPI.saveProjectLyric(p.projectId, lyricsStore.rawLrc)
    }
  } else {
    toastRef.value?.show('自动获取歌词失败，请手动导入', 'warn')
  }
}

async function importLrc() {
  try {
    const result = await window.electronAPI.openFileDialog({
      filters: [{ name: 'LRC 歌词', extensions: ['lrc'] }],
      properties: ['openFile']
    })
    if (!result.canceled && result.filePaths.length > 0) {
      const ok = await lyricsStore.importLyric(result.filePaths[0])
      if (ok) {
        toastRef.value?.show('歌词导入成功', 'success')
        // Save imported lyrics to project for persistence
        const p = currentProject.value
        if (p && lyricsStore.rawLrc) {
          await window.electronAPI.saveProjectLyric(p.projectId, lyricsStore.rawLrc)
        }
      }
    }
  } catch (e) {
    toastRef.value?.show('导入歌词失败', 'error')
  }
}

async function togglePlay() {
  console.log('[togglePlay] clicked, current isPlaying:', isPlaying.value)
  const next = !isPlaying.value
  if (next) {
    try {
      const ok = await audioStore.startAudio()
      if (ok) {
        isPlaying.value = true
        console.log('[togglePlay] audio started successfully')
      } else {
        toastRef.value?.show('音频启动失败，请检查设备设置', 'error')
        console.error('[togglePlay] audioStore.startAudio() returned false')
      }
    } catch (e: any) {
      toastRef.value?.show(`音频启动异常: ${e.message}`, 'error')
      console.error('[togglePlay] audioStore.startAudio() threw:', e)
    }
  } else {
    try {
      await audioStore.stopAudio()
      isPlaying.value = false
      console.log('[togglePlay] audio stopped')
    } catch (e: any) {
      console.error('[togglePlay] audioStore.stopAudio() threw:', e)
      isPlaying.value = false
    }
  }
}

async function toggleLive() {
  const next = !isLive.value
  if (next && !isPlaying.value) {
    try {
      const ok = await audioStore.startAudio()
      if (ok) {
        isPlaying.value = true
        isLive.value = true
      } else {
        toastRef.value?.show('音频启动失败，无法开启直播', 'error')
        return
      }
    } catch (e: any) {
      toastRef.value?.show(`直播启动异常: ${e.message}`, 'error')
      return
    }
  } else {
    isLive.value = next
  }
  toastRef.value?.show(isLive.value ? '直播已开启' : '直播已停止', 'info')
}

async function toggleAiCover() {
  const enable = !audioStore.aiCoverEnabled
  await audioStore.setAiCoverEnabled(enable)
  toastRef.value?.show(enable ? 'AI 跟唱已开启' : 'AI 跟唱已关闭', 'info')
}

async function switchMode(newMode: Mode) {
  if (newMode === mode.value) return
  if (isLive.value) {
    toastRef.value?.show('直播中无法切换模式，请先停止直播', 'warn')
    return
  }
  mode.value = newMode
  await aiStore.switchMode(newMode)
}

function reset() {
  isPlaying.value = false
  isLive.value = false
  lyricsStore.currentTimeMs = 0
  projectStore.currentProjectId = null
  lyricsStore.clear()
  audioStore.stopAudio()
}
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
.mode-switch button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.switching-hint {
  font-size: 12px;
  color: #ffaa00;
  align-self: center;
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
  align-items: flex-start;
}
.controls-panel .col {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.playback-col {
  min-width: 200px;
}
.playback-controls {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.offset-control {
  display: flex;
  align-items: center;
  gap: 8px;
}
.offset-control label {
  font-size: 12px;
  color: #888;
  width: 56px;
  flex-shrink: 0;
}
.offset-control input[type="range"] {
  flex: 1;
}
.offset-control span {
  font-size: 12px;
  color: #aaa;
  width: 50px;
  text-align: right;
  font-variant-numeric: tabular-nums;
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
.mixer-col {
  display: flex;
  gap: 20px;
  flex: 1;
}
.mixer-col .track {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
}
.mixer-col .track label {
  font-size: 12px;
  color: #888;
}
.mixer-col .track input[type="range"] {
  width: 100%;
}
.mixer-col .track span {
  font-size: 12px;
  color: #aaa;
  text-align: right;
}
.pitch-col {
  flex: 1;
  min-width: 240px;
}
.audio-panel {
  display: flex;
  gap: 24px;
}
.audio-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.audio-col h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 500;
  color: #aaa;
}
</style>
