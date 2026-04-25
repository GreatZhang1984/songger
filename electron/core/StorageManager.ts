import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'

/**
 * StorageManager
 * 管理 %APPDATA%/Songger/ 目录结构
 */
export class StorageManager {
  static readonly appDataPath = join(app.getPath('appData'), 'Songger')
  static readonly voicesPath = join(StorageManager.appDataPath, 'voices')
  static readonly projectsPath = join(StorageManager.appDataPath, 'projects')
  static readonly lyricsCachePath = join(StorageManager.appDataPath, 'lyrics_cache')
  static readonly modelsPath = join(StorageManager.appDataPath, 'models')
  static readonly logsPath = join(StorageManager.appDataPath, 'logs')

  static ensureDirectories(): void {
    const dirs = [
      StorageManager.appDataPath,
      StorageManager.voicesPath,
      StorageManager.projectsPath,
      StorageManager.lyricsCachePath,
      join(StorageManager.modelsPath, 'demucs'),
      join(StorageManager.modelsPath, 'gpt-sovits'),
      join(StorageManager.modelsPath, 'rvc'),
      StorageManager.logsPath
    ]
    for (const dir of dirs) {
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true })
      }
    }
  }

  static getProjectPath(projectId: string): string {
    return join(StorageManager.projectsPath, projectId)
  }

  static ensureProjectDir(projectId: string): string {
    const dir = StorageManager.getProjectPath(projectId)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    return dir
  }
}
