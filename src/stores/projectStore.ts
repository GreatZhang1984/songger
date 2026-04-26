import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export interface Project {
  projectId: string
  songName: string
  artist: string
  originalPath: string
  originalFormat: string
  noVocalsPath?: string
  vocalsPath?: string
  lrcPath?: string
  coverVoicePath?: string
  coverAudioPath?: string
  status: 'imported' | 'separating' | 'ready' | 'generating' | 'done' | 'error'
  createdAt: string
  updatedAt: string
}

export const useProjectStore = defineStore('project', () => {
  const projects = ref<Project[]>([])
  const currentProjectId = ref<string | null>(null)
  const separationProgress = ref(0)
  const generationProgress = ref(0)
  const isLoading = ref(false)
  const error = ref<string | null>(null)

  const currentProject = computed(() =>
    projects.value.find(p => p.projectId === currentProjectId.value) || null
  )

  const canSeparate = computed(() => {
    const p = currentProject.value
    return p && (p.status === 'imported' || p.status === 'ready') && p.originalPath
  })

  const canGenerate = computed(() => {
    const p = currentProject.value
    return p && p.status === 'ready' && p.lrcPath && p.noVocalsPath
  })

  async function importSong(filePath: string) {
    isLoading.value = true
    error.value = null
    try {
      const meta = await window.electronAPI.createProject(filePath)
      if (meta) {
        const project: Project = { ...meta, status: 'imported' }
        projects.value.unshift(project)
        currentProjectId.value = project.projectId
        return project
      }
      throw new Error('创建项目失败')
    } catch (e: any) {
      error.value = e.message || '导入失败'
      throw e
    } finally {
      isLoading.value = false
    }
  }

  async function loadProjects() {
    isLoading.value = true
    try {
      const list = await window.electronAPI.listProjects()
      projects.value = list.map((p: any) => ({
        ...p,
        status: p.noVocalsPath ? 'ready' : 'imported'
      }))
    } catch (e: any) {
      error.value = e.message || '加载失败'
    } finally {
      isLoading.value = false
    }
  }

  async function deleteProject(projectId: string) {
    try {
      const ok = await window.electronAPI.deleteProject(projectId)
      if (ok) {
        projects.value = projects.value.filter(p => p.projectId !== projectId)
        if (currentProjectId.value === projectId) {
          currentProjectId.value = null
        }
      }
      return ok
    } catch (e) {
      return false
    }
  }

  function selectProject(id: string) {
    currentProjectId.value = id
  }

  async function updateProjectStatus(projectId: string, status: Project['status']) {
    const p = projects.value.find(p => p.projectId === projectId)
    if (p) p.status = status
    // Persist to disk
    try {
      await window.electronAPI.updateProject(projectId, { status })
    } catch (e) {
      console.error('[projectStore] Failed to persist status:', e)
    }
  }

  async function updateProjectField(projectId: string, field: keyof Project, value: any) {
    const p = projects.value.find(p => p.projectId === projectId)
    if (p) (p as any)[field] = value
    // Persist to disk
    try {
      const patch: any = {}
      patch[field] = value
      await window.electronAPI.updateProject(projectId, patch)
    } catch (e) {
      console.error('[projectStore] Failed to persist field:', e)
    }
  }

  return {
    projects, currentProjectId, currentProject,
    separationProgress, generationProgress,
    isLoading, error,
    canSeparate, canGenerate,
    importSong, loadProjects, deleteProject, selectProject,
    updateProjectStatus, updateProjectField
  }

})
