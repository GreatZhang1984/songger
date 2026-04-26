import { app } from 'electron'
import { join } from 'path'
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, unlinkSync } from 'fs'
import { createHash } from 'crypto'
import { StorageManager } from './StorageManager'
import { logger } from './Logger'

export interface ProjectMeta {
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
  createdAt: string
  updatedAt: string
}

/**
 * ProjectManager
 * 管理用户项目生命周期：创建、导入、分离、保存元数据
 */
export class ProjectManager {
  private projectsDir = StorageManager.projectsPath

  createProject(songPath: string): ProjectMeta {
    const stat = existsSync(songPath)
    if (!stat) throw new Error('Song file not found')

    const projectId = createHash('md5')
      .update(songPath + Date.now())
      .digest('hex')
      .slice(0, 16)

    const fileName = songPath.split('\\').pop() || 'unknown'
    const songName = fileName.replace(/\.[^.]+$/, '')
    const ext = fileName.match(/\.[^.]+$/)?.[0] || ''

    const projectDir = StorageManager.ensureProjectDir(projectId)
    const originalDest = join(projectDir, `original${ext}`)
    copyFileSync(songPath, originalDest)

    const meta: ProjectMeta = {
      projectId,
      songName,
      artist: '',
      originalPath: originalDest,
      originalFormat: ext.slice(1),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }

    this.saveMeta(projectId, meta)
    logger.info('[ProjectManager] Created project:', projectId, songName)
    return meta
  }

  getProject(projectId: string): ProjectMeta | null {
    const metaPath = join(this.projectsDir, projectId, 'project.json')
    if (!existsSync(metaPath)) return null
    try {
      const raw = readFileSync(metaPath, 'utf-8').replace(/^﻿/, '')
      return JSON.parse(raw) as ProjectMeta
    } catch (e) {
      logger.error('[ProjectManager] Failed to read project meta:', e)
      return null
    }
  }

  listProjects(): ProjectMeta[] {
    try {
      const dirs = existsSync(this.projectsDir)
        ? require('fs').readdirSync(this.projectsDir)
        : []
      const projects: ProjectMeta[] = []
      for (const dir of dirs) {
        const meta = this.getProject(dir)
        if (meta) projects.push(meta)
      }
      return projects.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    } catch (e) {
      logger.error('[ProjectManager] listProjects failed:', e)
      return []
    }
  }

  deleteProject(projectId: string): boolean {
    try {
      const projectDir = join(this.projectsDir, projectId)
      if (!existsSync(projectDir)) return false
      // 递归删除目录
      const rmSync = require('fs').rmSync
      rmSync(projectDir, { recursive: true })
      logger.info('[ProjectManager] Deleted project:', projectId)
      return true
    } catch (e) {
      logger.error('[ProjectManager] deleteProject failed:', e)
      return false
    }
  }

  updateProject(projectId: string, patch: Partial<ProjectMeta>): ProjectMeta | null {
    const meta = this.getProject(projectId)
    if (!meta) return null
    const updated = { ...meta, ...patch, updatedAt: new Date().toISOString() }
    this.saveMeta(projectId, updated)
    return updated
  }

  saveLyric(projectId: string, lrcText: string): string | null {
    const meta = this.getProject(projectId)
    if (!meta) return null
    const projectDir = join(this.projectsDir, projectId)
    const lrcPath = join(projectDir, 'lyrics.lrc')
    try {
      writeFileSync(lrcPath, lrcText, 'utf-8')
      this.updateProject(projectId, { lrcPath })
      return lrcPath
    } catch (e) {
      logger.error('[ProjectManager] saveLyric failed:', e)
      return null
    }
  }

  private saveMeta(projectId: string, meta: ProjectMeta): void {
    const metaPath = join(this.projectsDir, projectId, 'project.json')
    writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf-8')
  }
}
