import { spawn, ChildProcess, execSync } from 'child_process'
import { app } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'

function findPythonExe(): string {
  if (process.platform === 'win32') {
    for (const cmd of ['py', 'python', 'python3']) {
      try {
        const out = execSync(`where.exe ${cmd}`, { encoding: 'utf-8' }).trim().split('\r\n')[0]
        if (out) return out
      } catch {}
    }
  } else {
    for (const cmd of ['python3', 'python']) {
      try { if (execSync(`which ${cmd}`, { encoding: 'utf-8' }).trim()) return cmd } catch {}
    }
  }
  return process.platform === 'win32' ? 'python' : 'python3'
}

export type ServiceName = 'demucs' | 'gptsovits' | 'rvc'
export type ServiceState = 'idle' | 'starting' | 'ready' | 'error'

interface ServiceConfig {
  exeName: string
  scriptName: string  // Python script fallback name (e.g. demucs_service.py)
  args: string[]
  port: number
  healthPath: string
  vramMB: number
}

const SERVICE_CONFIG: Record<ServiceName, ServiceConfig> = {
  demucs: {
    exeName: 'songger_demucs.exe',
    scriptName: 'demucs_service.py',
    args: [],
    port: 0, // Demucs 为命令行工具，无常驻服务端口
    healthPath: '',
    vramMB: 2048
  },
  gptsovits: {
    exeName: 'songger_gptsovits.exe',
    scriptName: 'gptsovits_service.py',
    args: ['--port', '9872'],
    port: 9872,
    healthPath: '/',
    vramMB: 6144
  },
  rvc: {
    exeName: 'songger_rvc.exe',
    scriptName: 'rvc_service.py',
    args: ['--port', '9873'],
    port: 9873,
    healthPath: '/',
    vramMB: 4096
  }
}

/**
 * AIProcessManager
 * 统一管理 AI 子进程生命周期：启动、停止、健康检查、崩溃重启、显存互斥
 */
export class AIProcessManager {
  private processes: Partial<Record<ServiceName, ChildProcess>> = {}
  private states: Record<ServiceName, ServiceState> = {
    demucs: 'idle',
    gptsovits: 'idle',
    rvc: 'idle'
  }
  private healthTimers: Partial<Record<ServiceName, NodeJS.Timer>> = {}
  private restartCounts: Partial<Record<ServiceName, number>> = {}
  private restartDelays: Partial<Record<ServiceName, number>> = {}

  // 显存互斥锁：GPT-SoVITS 和 RVC 不能同时加载
  private gpuLock: ServiceName | null = null

  private getBasePath(): string {
    // In dev mode, __dirname is dist-electron/, so ../ goes to project root
    return app.isPackaged
      ? join(process.resourcesPath, 'ai-services')
      : join(__dirname, '../ai-services')
  }

  constructor() {
    app.on('before-quit', () => this.stopAll())
  }

  async start(service: ServiceName): Promise<boolean> {
    if (this.states[service] === 'ready' || this.states[service] === 'starting') {
      return true
    }

    // 显存互斥检查
    if (service !== 'demucs') {
      if (this.gpuLock && this.gpuLock !== service) {
        console.log(`[AIProcessManager] GPU locked by ${this.gpuLock}, stopping it first`)
        await this.stop(this.gpuLock)
      }
    }

    this.states[service] = 'starting'
    this.emitStatusChange(service)

    const config = SERVICE_CONFIG[service]
    const basePath = this.getBasePath()
    let exePath = join(basePath, config.exeName)
    let args = config.args

    // Dev mode fallback: if .exe doesn't exist, try Python script
    if (!existsSync(exePath)) {
      const pythonExe = findPythonExe()
      const scriptPath = join(basePath, config.scriptName)
      if (existsSync(scriptPath)) {
        exePath = pythonExe
        args = [scriptPath, ...config.args]
        console.log(`[AIProcessManager] ${service} exe not found, falling back to Python script: ${scriptPath}`)
      }
    }

    try {
      const proc = spawn(exePath, args, {
        cwd: basePath,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      })

      this.processes[service] = proc
      this.restartCounts[service] = 0
      this.restartDelays[service] = 1000

      proc.stdout?.on('data', (data) => {
        console.log(`[${service}] ${data.toString().trim()}`)
      })
      proc.stderr?.on('data', (data) => {
        console.error(`[${service}] ${data.toString().trim()}`)
      })

      proc.on('exit', (code) => {
        console.log(`[AIProcessManager] ${service} exited with code ${code}`)
        this.handleCrash(service)
      })

      proc.on('error', (err) => {
        console.error(`[AIProcessManager] ${service} error:`, err)
        this.states[service] = 'error'
        this.emitStatusChange(service)
      })

      // Demucs 无健康检查，直接标记 ready
      if (service === 'demucs') {
        this.states[service] = 'ready'
        this.emitStatusChange(service)
        return true
      }

      // 启动健康检查轮询
      await this.waitForHealthy(service, config.port, config.healthPath)
      this.gpuLock = service
      this.states[service] = 'ready'
      this.emitStatusChange(service)
      this.startHealthCheck(service, config.port, config.healthPath)

      return true
    } catch (e) {
      console.error(`[AIProcessManager] Failed to start ${service}:`, e)
      this.states[service] = 'error'
      this.emitStatusChange(service)
      return false
    }
  }

  async stop(service: ServiceName): Promise<void> {
    const proc = this.processes[service]
    if (!proc || proc.killed) {
      this.states[service] = 'idle'
      this.emitStatusChange(service)
      return
    }

    // 取消健康检查
    if (this.healthTimers[service]) {
      clearInterval(this.healthTimers[service] as NodeJS.Timeout)
      delete this.healthTimers[service]
    }

    // 优雅关闭：SIGTERM → 5s 超时 → SIGKILL
    proc.kill('SIGTERM')
    await new Promise(resolve => setTimeout(resolve, 5000))

    if (!proc.killed) {
      proc.kill('SIGKILL')
    }

    delete this.processes[service]
    if (this.gpuLock === service) this.gpuLock = null
    this.states[service] = 'idle'
    this.emitStatusChange(service)
  }

  stopAll(): void {
    (['demucs', 'gptsovits', 'rvc'] as ServiceName[]).forEach(s => {
      this.stop(s).catch(() => {})
    })
  }

  getState(service: ServiceName): ServiceState {
    return this.states[service]
  }

  getAllStates(): Record<ServiceName, ServiceState> {
    return { ...this.states }
  }

  private async waitForHealthy(service: ServiceName, port: number, path: string): Promise<void> {
    const maxAttempts = 30
    const interval = 1000
    for (let i = 0; i < maxAttempts; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(2000) })
        if (res.ok || res.status === 404) {
          console.log(`[AIProcessManager] ${service} healthy after ${i + 1}s`)
          return
        }
      } catch {
        // ignore
      }
      await new Promise(r => setTimeout(r, interval))
    }
    throw new Error(`Service ${service} health check timeout`)
  }

  private startHealthCheck(service: ServiceName, port: number, path: string): void {
    let failCount = 0
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(5000) })
        if (res.ok || res.status === 404) {
          failCount = 0
          return
        }
      } catch {
        // ignore
      }
      failCount++
      if (failCount >= 3) {
        console.error(`[AIProcessManager] ${service} health check failed 3 times`)
        clearInterval(timer)
        this.handleCrash(service)
      }
    }, 2000)
    this.healthTimers[service] = timer
  }

  private handleCrash(service: ServiceName): void {
    delete this.processes[service]
    if (this.gpuLock === service) this.gpuLock = null

    const count = (this.restartCounts[service] || 0) + 1
    this.restartCounts[service] = count

    if (count > 3) {
      console.error(`[AIProcessManager] ${service} crashed ${count} times, giving up`)
      this.states[service] = 'error'
      this.emitStatusChange(service)
      return
    }

    const delay = (this.restartDelays[service] || 1000)
    this.restartDelays[service] = delay * 2
    console.log(`[AIProcessManager] ${service} will restart in ${delay}ms (attempt ${count}/3)`)

    setTimeout(() => {
      this.start(service)
    }, delay)
  }

  private emitStatusChange(service: ServiceName): void {
    const { BrowserWindow } = require('electron')
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      win.webContents.send('ai:service-status-change', { [service]: this.states[service] })
    }
  }
}
