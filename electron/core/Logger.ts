import { app } from 'electron'
import { join } from 'path'
import { writeFileSync, appendFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'fs'
import { format } from 'util'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/**
 * Logger
 * 应用内日志系统：按日期滚动，保留 7 天
 */
class Logger {
  private logsDir: string
  private currentFile: string
  private startTime = Date.now()

  constructor() {
    this.logsDir = join(app.getPath('appData'), 'Songger', 'logs')
    if (!existsSync(this.logsDir)) {
      mkdirSync(this.logsDir, { recursive: true })
    }
    this.currentFile = this.getLogFilePath()
    this.cleanupOldLogs()
  }

  private getLogFilePath(): string {
    const date = new Date().toISOString().slice(0, 10)
    return join(this.logsDir, `${date}.log`)
  }

  private cleanupOldLogs(): void {
    try {
      const files = readdirSync(this.logsDir)
      const now = Date.now()
      const sevenDays = 7 * 24 * 60 * 60 * 1000
      for (const file of files) {
        const filePath = join(this.logsDir, file)
        const stat = statSync(filePath)
        if (now - stat.mtimeMs > sevenDays) {
          unlinkSync(filePath)
        }
      }
    } catch (e) {
      console.error('[Logger] cleanup failed:', e)
    }
  }

  private formatMessage(level: LogLevel, ...args: unknown[]): string {
    const timestamp = new Date().toISOString()
    const message = format(...args)
    return `[${timestamp}] [${level.toUpperCase()}] ${message}\n`
  }

  private write(level: LogLevel, ...args: unknown[]): void {
    const line = this.formatMessage(level, ...args)
    // 同时输出到控制台和文件
    const consoleFn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log
    consoleFn(line.trim())
    try {
      appendFileSync(this.currentFile, line)
    } catch (e) {
      console.error('[Logger] write failed:', e)
    }
  }

  debug(...args: unknown[]) { this.write('debug', ...args) }
  info(...args: unknown[]) { this.write('info', ...args) }
  warn(...args: unknown[]) { this.write('warn', ...args) }
  error(...args: unknown[]) { this.write('error', ...args) }

  getLogsPath(): string {
    return this.logsDir
  }

  getUptimeMs(): number {
    return Date.now() - this.startTime
  }
}

export const logger = new Logger()
