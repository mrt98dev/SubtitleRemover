import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createInterface } from 'node:readline'
import type { EngineState } from '@shared/types'

export interface SidecarOptions {
  command: string
  args: string[]
  env?: NodeJS.ProcessEnv
  cwd?: string
  readyTimeoutMs?: number // import torch lần đầu có thể chậm
  healthIntervalMs?: number
  maxRestarts?: number // số lần tự khởi động lại tối đa trong restartWindowMs
  restartWindowMs?: number
  log?: (line: string) => void
}

/** Quản lý vòng đời tiến trình `python -m vsr_engine serve`: spawn, chờ ready, health check, tự restart, kill. */
export class Sidecar extends EventEmitter {
  state: EngineState = { status: 'stopped', port: null, token: null, error: null }
  private child: ChildProcess | null = null
  private stopping = false
  private restarts: number[] = []
  private healthTimer: NodeJS.Timeout | null = null
  private restartTimer: NodeJS.Timeout | null = null
  private readonly o: Required<Omit<SidecarOptions, 'env' | 'cwd' | 'log'>> & SidecarOptions

  constructor(opts: SidecarOptions) {
    super()
    this.o = { readyTimeoutMs: 120_000, healthIntervalMs: 5000, maxRestarts: 3, restartWindowMs: 60_000, ...opts }
  }

  private set(patch: Partial<EngineState>): void {
    this.state = { ...this.state, ...patch }
    this.emit('status', this.state)
  }

  private log(line: string): void {
    this.o.log?.(line)
  }

  /** Khởi động; resolve khi engine trả lời health, reject nếu tiến trình chết hoặc quá thời gian. */
  start(): Promise<void> {
    this.stopping = false
    if (this.restartTimer) clearTimeout(this.restartTimer)
    return this.spawnOnce()
  }

  private spawnOnce(): Promise<void> {
    const token = randomBytes(24).toString('base64url')
    this.set({ status: 'starting', port: null, token: null, error: null })
    const child = spawn(this.o.command, this.o.args, {
      cwd: this.o.cwd,
      env: { ...process.env, ...this.o.env, VSR_TOKEN: token, VSR_PARENT_PID: String(process.pid), PYTHONUNBUFFERED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })
    this.child = child
    const stderrTail: string[] = []
    createInterface({ input: child.stderr! }).on('line', (l) => {
      this.log(`[engine] ${l}`)
      this.emit('log', `[engine] ${l}`)
      stderrTail.push(l)
      if (stderrTail.length > 20) stderrTail.shift()
    })

    return new Promise<void>((resolve, reject) => {
      let settled = false
      const fail = (msg: string): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(new Error(msg))
      }
      const timer = setTimeout(() => {
        fail('Engine không phản hồi (quá thời gian khởi động)')
        child.kill('SIGKILL')
      }, this.o.readyTimeoutMs)

      createInterface({ input: child.stdout! }).on('line', async (line) => {
        this.log(`[engine:out] ${line}`)
        this.emit('log', `[engine:out] ${line}`)
        let msg: { event?: string; port?: number }
        try {
          msg = JSON.parse(line)
        } catch {
          return
        }
        if (msg.event !== 'ready' || typeof msg.port !== 'number' || settled) return
        if (!(await this.healthy(msg.port, token, 10))) {
          fail('Engine không vượt qua health check')
          child.kill('SIGKILL')
          return
        }
        settled = true
        clearTimeout(timer)
        this.set({ status: 'ready', port: msg.port, token, error: null })
        this.startHealthLoop(msg.port, token, child)
        resolve()
      })

      child.on('error', (e) => fail(`Không chạy được engine: ${e.message}`))
      child.on('exit', (code, signal) => {
        this.stopHealthLoop()
        if (this.child === child) this.child = null
        const detail = stderrTail.slice(-5).join('\n')
        fail(`Engine thoát (code ${code ?? signal})${detail ? `: ${detail}` : ''}`)
        if (this.stopping) {
          this.set({ status: 'stopped', port: null, token: null })
          return
        }
        this.onCrash(`Engine dừng bất thường (code ${code ?? signal})${detail ? `\n${detail}` : ''}`)
      })
    })
  }

  private onCrash(error: string): void {
    const now = Date.now()
    this.restarts = this.restarts.filter((t) => now - t < this.o.restartWindowMs)
    if (this.restarts.length >= this.o.maxRestarts) {
      this.set({ status: 'failed', port: null, token: null, error })
      return
    }
    this.restarts.push(now)
    this.set({ status: 'crashed', port: null, token: null, error })
    const delay = 500 * 2 ** (this.restarts.length - 1)
    this.restartTimer = setTimeout(() => {
      this.spawnOnce().then(
        () => this.emit('restarted', this.state),
        () => {} // lỗi đã được xử lý qua sự kiện exit → onCrash
      )
    }, delay)
  }

  private async healthy(port: number, token: string, attempts = 1): Promise<boolean> {
    for (let i = 0; i < attempts; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/system/health`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(3000)
        })
        if (res.ok) return true
        if (res.status === 401) return false
      } catch {
        // chưa sẵn sàng
      }
      await new Promise((r) => setTimeout(r, 200))
    }
    return false
  }

  private startHealthLoop(port: number, token: string, child: ChildProcess): void {
    let failures = 0
    this.healthTimer = setInterval(async () => {
      if (await this.healthy(port, token)) failures = 0
      else if (++failures >= 3) {
        this.log('[sidecar] health check thất bại 3 lần, khởi động lại engine')
        child.kill('SIGKILL')
      }
    }, this.o.healthIntervalMs)
  }

  private stopHealthLoop(): void {
    if (this.healthTimer) clearInterval(this.healthTimer)
    this.healthTimer = null
  }

  async stop(): Promise<void> {
    this.stopping = true
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.stopHealthLoop()
    const child = this.child
    if (!child || child.exitCode !== null) {
      this.set({ status: 'stopped', port: null, token: null })
      return
    }
    await new Promise<void>((resolve) => {
      const kill = setTimeout(() => child.kill('SIGKILL'), 3000)
      child.once('exit', () => {
        clearTimeout(kill)
        resolve()
      })
      child.kill('SIGTERM')
    })
  }

  /** Khởi động lại thủ công (vd. đổi thiết bị); xoá bộ đếm restart. */
  async restart(): Promise<void> {
    await this.stop()
    this.restarts = []
    await this.start()
  }
}
