<template>
  <div class="home">
    <header class="toolbar">
      <h1>Songger</h1>
      <nav>
        <router-link to="/settings">设置</router-link>
      </nav>
    </header>
    <main class="content">
      <section class="panel wide">
        <div class="section-header">
          <h2>最近项目</h2>
          <router-link to="/sing">
            <button class="primary">+ 新建演唱</button>
          </router-link>
        </div>
        <div class="project-list">
          <div
            v-for="p in recentProjects"
            :key="p.projectId"
            class="project-card"
            @click="openProject(p.projectId)"
            style="cursor: pointer;"
          >
            <div class="name">{{ p.songName }}</div>
            <div class="meta">
              <span class="status" :class="p.status">{{ statusLabel(p.status) }}</span>
              <span class="date">{{ formatDate(p.updatedAt) }}</span>
            </div>
          </div>
          <div v-if="recentProjects.length === 0" class="empty">
            暂无项目，点击上方按钮开始
          </div>
        </div>
      </section>

      <section class="panel">
        <h2>音频设备</h2>
        <DeviceSelector />
      </section>

      <section class="panel">
        <h2>VU Meter</h2>
        <VUMeter />
      </section>

      <section class="panel wide">
        <h2>AI 服务状态</h2>
        <div class="ai-status">
          <div class="service" v-for="(state, name) in aiStore.services" :key="name">
            <span class="name">{{ name }}</span>
            <span class="state" :class="state">{{ state }}</span>
            <button @click="toggleService(name as ServiceName)">
              {{ state === 'idle' || state === 'error' ? '启动' : '停止' }}
            </button>
          </div>
        </div>
      </section>
    </main>

    <ToastNotification ref="toastRef" />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAudioStore } from '@/stores/audioStore'
import { useProjectStore } from '@/stores/projectStore'
import { useAIStore, type ServiceName } from '@/stores/aiStore'
import DeviceSelector from '@/components/DeviceSelector.vue'
import VUMeter from '@/components/VUMeter.vue'
import ToastNotification from '@/components/ToastNotification.vue'

const router = useRouter()
const audioStore = useAudioStore()
const projectStore = useProjectStore()
const aiStore = useAIStore()
const toastRef = ref<InstanceType<typeof ToastNotification>>()

const recentProjects = ref<Array<{
  projectId: string
  songName: string
  status: string
  updatedAt: string
}>>([])

onMounted(async () => {
  audioStore.loadDevices()
  aiStore.refreshStatus()

  // 加载项目列表到 store
  try {
    await projectStore.loadProjects()
    recentProjects.value = projectStore.projects.slice(0, 5)
  } catch (e) {
    console.log('Projects not yet available')
  }
})

async function toggleService(name: ServiceName) {
  try {
    if (aiStore.services[name] === 'idle' || aiStore.services[name] === 'error') {
      await window.electronAPI.startService(name)
      toastRef.value?.show(`${name} 启动中...`, 'info')
    } else {
      await window.electronAPI.stopService(name)
      toastRef.value?.show(`${name} 已停止`, 'info')
    }
    await aiStore.refreshStatus()
  } catch (e) {
    toastRef.value?.show(`操作失败: ${e}`, 'error')
  }
}

function statusLabel(status: string): string {
  const map: Record<string, string> = {
    imported: '已导入',
    separating: '分离中',
    ready: '就绪',
    generating: '生成中',
    done: '完成',
    error: '错误'
  }
  return map[status] || status
}

function formatDate(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

async function openProject(projectId: string) {
  // Always fetch latest project data from disk to ensure noVocalsPath etc. are up to date
  try {
    const project = await window.electronAPI.getProject(projectId)
    if (project) {
      const idx = projectStore.projects.findIndex(p => p.projectId === projectId)
      if (idx >= 0) {
        // Merge latest data, preserving status if disk doesn't have it
        projectStore.projects[idx] = {
          ...project,
          status: project.noVocalsPath ? 'ready' : 'imported'
        }
      } else {
        projectStore.projects.push({
          ...project,
          status: project.noVocalsPath ? 'ready' : 'imported'
        })
      }
    }
  } catch (e) {
    console.error('[HomeView] Failed to load project:', e)
  }
  projectStore.selectProject(projectId)
  router.push('/sing')
}
</script>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 24px;
  border-bottom: 1px solid #2a2a2e;
}
.toolbar h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}
.toolbar nav a {
  color: #888;
  text-decoration: none;
  font-size: 14px;
}
.toolbar nav a:hover {
  color: #e8e8ec;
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
.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}
.section-header h2 {
  margin: 0;
}
button.primary {
  background: #2d6cdf;
  color: #fff;
  border: none;
  border-radius: 6px;
  padding: 8px 16px;
  font-size: 13px;
  cursor: pointer;
}
.project-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.project-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #252529;
  border-radius: 8px;
  padding: 12px 16px;
}
.project-card .name {
  font-size: 14px;
  font-weight: 500;
}
.meta {
  display: flex;
  align-items: center;
  gap: 12px;
}
.status {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 4px;
  text-transform: uppercase;
}
.status.imported { background: #333; color: #888; }
.status.ready { background: #1a3a1e; color: #44ff44; }
.status.error { background: #3a1a1e; color: #ff4444; }
.date {
  font-size: 12px;
  color: #666;
}
.empty {
  text-align: center;
  padding: 24px;
  color: #555;
  font-size: 13px;
}
.ai-status {
  display: flex;
  gap: 16px;
}
.service {
  display: flex;
  align-items: center;
  gap: 10px;
  background: #252529;
  padding: 10px 16px;
  border-radius: 8px;
}
.name {
  font-size: 13px;
  font-weight: 500;
  text-transform: uppercase;
}
.state {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 4px;
}
.state.idle { background: #333; color: #888; }
.state.starting { background: #3a3a1e; color: #ffaa00; }
.state.ready { background: #1a3a1e; color: #44ff44; }
.state.error { background: #3a1a1e; color: #ff4444; }
button {
  background: #2d6cdf;
  color: #fff;
  border: none;
  border-radius: 4px;
  padding: 4px 12px;
  font-size: 12px;
  cursor: pointer;
}
button:hover {
  background: #3a7eef;
}
</style>
