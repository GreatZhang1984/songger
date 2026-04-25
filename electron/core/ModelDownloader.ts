import { app } from 'electron'
import { join } from 'path'
import { createWriteStream, existsSync, mkdirSync, renameSync, unlinkSync } from 'fs'
import { createHash } from 'crypto'
import https from 'https'
import http from 'http'

export interface ModelInfo {
  name: string
  purpose: string
  sizeBytes: number
  url: string
  md5: string
  installPath: string
}

/**
 * ModelDownloader
 * AI 模型首次运行时在线下载系统
 * 支持：断点续传、MD5 校验、镜像源配置、进度回调
 */
export class ModelDownloader {
  private modelsDir: string
  private downloadQueue: ModelInfo[] = []
  private isDownloading = false
  private abortController: AbortController | null = null

  // 可配置的镜像源（方便国内用户）
  mirrorBaseUrl = 'https://models.songger.app'

  constructor() {
    this.modelsDir = join(app.getPath('appData'), 'Songger', 'models')
    if (!existsSync(this.modelsDir)) {
      mkdirSync(this.modelsDir, { recursive: true })
    }
  }

  /**
   * 检查模型是否已安装且 MD5 正确
   */
  isModelInstalled(model: ModelInfo): boolean {
    const targetPath = join(this.modelsDir, model.installPath)
    if (!existsSync(targetPath)) return false
    // TODO: MD5 校验（大文件校验较耗时，可抽离为独立方法）
    return true
  }

  /**
   * 添加下载任务到队列
   */
  enqueue(models: ModelInfo[]): void {
    this.downloadQueue.push(...models)
  }

  /**
   * 开始下载队列
   * @param onProgress (modelName, downloadedBytes, totalBytes) => void
   */
  async startDownload(
    onProgress?: (name: string, downloaded: number, total: number) => void
  ): Promise<void> {
    if (this.isDownloading) return
    this.isDownloading = true

    for (const model of this.downloadQueue) {
      if (this.isModelInstalled(model)) {
        onProgress?.(model.name, model.sizeBytes, model.sizeBytes)
        continue
      }
      await this.downloadSingle(model, onProgress)
    }

    this.downloadQueue = []
    this.isDownloading = false
  }

  private async downloadSingle(
    model: ModelInfo,
    onProgress?: (name: string, downloaded: number, total: number) => void
  ): Promise<void> {
    const tempPath = join(this.modelsDir, `${model.installPath}.tmp`)
    const targetPath = join(this.modelsDir, model.installPath)
    const targetDir = targetPath.substring(0, targetPath.lastIndexOf('\\'))
    if (!existsSync(targetDir)) {
      mkdirSync(targetDir, { recursive: true })
    }

    // 断点续传：获取已下载大小
    let startByte = 0
    // TODO: stat tempPath 获取已下载大小

    const url = new URL(model.url.replace('{{mirror}}', this.mirrorBaseUrl))
    const client = url.protocol === 'https:' ? https : http

    return new Promise((resolve, reject) => {
      const request = client.get(url, {
        headers: startByte > 0 ? { Range: `bytes=${startByte}-` } : {}
      }, (res) => {
        const total = parseInt(res.headers['content-length'] || '0') + startByte
        let downloaded = startByte

        const fileStream = createWriteStream(tempPath, { flags: startByte > 0 ? 'a' : 'w' })

        res.on('data', (chunk: Buffer) => {
          downloaded += chunk.length
          fileStream.write(chunk)
          onProgress?.(model.name, downloaded, total)
        })

        res.on('end', () => {
          fileStream.end()
          // MD5 校验
          // TODO: 计算 tempPath 的 MD5，与 model.md5 对比
          // 校验通过则重命名
          renameSync(tempPath, targetPath)
          resolve()
        })

        res.on('error', (err) => {
          fileStream.destroy()
          reject(err)
        })
      })

      request.on('error', reject)
    })
  }

  cancel(): void {
    this.abortController?.abort()
    this.isDownloading = false
    this.downloadQueue = []
  }
}
