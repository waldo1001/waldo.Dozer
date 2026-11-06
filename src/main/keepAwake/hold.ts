import type { SessionId, SessionSummary, TaskView } from '../../shared/contracts'
import { log } from '../platform/log'

/** Slice 46, P8: how long the Mac is kept awake after the last running work ended or started waiting. */
export const RELEASE_DELAY_MS = 30_000
/** Slice 46, P3: the screen still turns off. */
export const BLOCKER_TYPE = 'prevent-app-suspension' as const

export interface KeepAwakeDeps {
  start(): number
  stop(id: number): void
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(timer: unknown): void
}

/**
 * Slice 46: one power-save blocker while any session works or runs a subagent (B1-B9). No Electron import: the
 * blocker, the timer and the logging of Electron's failures go through `deps`.
 */
export class KeepAwake {
  private readonly working = new Set<SessionId>()
  private readonly subagents = new Set<SessionId>()
  private blockerId: number | null = null
  private timer: unknown = null
  private stopped = false

  constructor(
    private readonly deps: KeepAwakeDeps,
    private enabled: boolean
  ) {}

  onSummary(summary: SessionSummary): void {
    if (summary.origin === 'claunes' && summary.status === 'working') this.working.add(summary.id)
    else this.working.delete(summary.id)
    this.evaluate()
  }

  onTasks(sessionId: SessionId, tasks: readonly TaskView[]): void {
    if (tasks.some((t) => t.state === 'running' && t.subagentType !== null)) this.subagents.add(sessionId)
    else this.subagents.delete(sessionId)
    this.evaluate()
  }

  setEnabled(enabled: boolean): void {
    if (this.stopped) return
    this.enabled = enabled
    if (!enabled) {
      this.cancelTimer()
      this.release()
      return
    }
    this.evaluate()
  }

  /** At quit: stops the blocker and ignores everything after it. Safe to call twice. */
  stop(): void {
    if (this.stopped) return
    this.stopped = true
    this.cancelTimer()
    this.release()
  }

  isHolding(): boolean {
    return this.blockerId !== null
  }

  private hasRunningWork(): boolean {
    return this.working.size > 0 || this.subagents.size > 0
  }

  private evaluate(): void {
    if (this.stopped || !this.enabled) return
    if (this.hasRunningWork()) {
      this.cancelTimer()
      this.take()
    } else if (this.blockerId !== null && this.timer === null) {
      this.timer = this.deps.setTimer(() => {
        this.timer = null
        this.release()
      }, RELEASE_DELAY_MS)
    }
  }

  private take(): void {
    if (this.blockerId !== null) return
    try {
      this.blockerId = this.deps.start()
      log('info', 'keepAwake', 'hold taken')
    } catch (error) {
      this.blockerId = null
      log('warn', 'keepAwake', 'start failed', { error: String(error) })
    }
  }

  private release(): void {
    if (this.blockerId === null) return
    const id = this.blockerId
    this.blockerId = null
    try {
      this.deps.stop(id)
      log('info', 'keepAwake', 'hold released')
    } catch (error) {
      log('warn', 'keepAwake', 'stop failed', { error: String(error) })
    }
  }

  private cancelTimer(): void {
    if (this.timer === null) return
    this.deps.clearTimer(this.timer)
    this.timer = null
  }
}
