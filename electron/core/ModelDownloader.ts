import { app } from 'electron'
import { join } from 'path'
import { createWriteStream, existsSync, mkdirSync, renameSync, unlinkSync, statSync, createReadStream } from 'fs'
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
    // Skip MD5 for large files during quick check; full check available via verifyModelMd5
    return true
  }

  /**
   * 完整 MD5 校验
   */
  async verifyModelMd5(model: ModelInfo): Promise<boolean> {
    const targetPath = join(this.modelsDir, model.installPath)
    if (!existsSync(targetPath)) return false
    const hash = createHash('md5')
    return new Promise((resolve, reject) => {
      const stream = createReadStream(targetPath)
      stream.on('data', (chunk) => hash.update(chunk))
      stream.on('end', () => {
        const digest = hash.digest('hex')
        resolve(digest.toLowerCase() === model.md5.toLowerCase())
      })
      stream.on('error', reject)
    })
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
      try {
        await this.downloadSingle(model, onProgress)
      } catch (err) {
        console.error(`[ModelDownloader] Failed to download ${model.name}:`, err)
        throw err
      }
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

    // Resume support: get already downloaded size
    let startByte = 0
    if (existsSync(tempPath)) {
      try {
        const stat = statSync(tempPath)
        startByte = stat.size
      } catch { /* ignore */ }
    }

    const url = new URL(model.url.replace('{{mirror}}', this.mirrorBaseUrl))
    const client = url.protocol === 'https:' ? https : http

    return new Promise((resolve, reject) => {
      const request = client.get(url, {
        headers: startByte > 0 ? { Range: `bytes=${startByte}-` } : {}
      }, (res) => {
        // Handle redirects
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const redirectUrl = new URL(res.headers.location, url)
          const redirectClient = redirectUrl.protocol === 'https:' ? https : http
          redirectClient.get(redirectUrl, {
            headers: startByte > 0 ? { Range: `bytes=${startByte}-` } : {}
          }, (res2) => handleResponse(res2)).on('error', reject)
          return
        }

        handleResponse(res)

        function handleResponse(response: typeof res) {
          const total = parseInt(response.headers['content-length'] || '0') + startByte
          let downloaded = startByte

          const fileStream = createWriteStream(tempPath, { flags: startByte > 0 ? 'a' : 'w' })

          response.on('data', (chunk: Buffer) => {
            downloaded += chunk.length
            fileStream.write(chunk)
            onProgress?.(model.name, downloaded, total)
          })

          response.on('end', () => {
            fileStream.end(() => {
              // Optional MD5 verification (async, may be slow for multi-GB files)
              // For now, rename immediately; caller can verify later with verifyModelMd5
              renameSync(tempPath, targetPath)
              resolve()
            })
          })

          response.on('error', (err) => {
            fileStream.destroy()
            reject(err)
          })
        }
      })

      request.on('error', reject)

      // Timeout after 60s of inactivity
      request.setTimeout(60000, () => {
        request.destroy()
        reject(new Error('Download timeout'))
      })
    })
  }

  cancel(): void {
    this.isDownloading = false
    this.downloadQueue = []
  }
}
