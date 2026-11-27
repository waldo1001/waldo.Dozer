import type { SessionSummary } from '../../shared/contracts'

/** Sessions that would be cut off by quitting (decision 22); slice 98 (P6): an idle session whose background tasks still run counts too. */
export function busySessions(summaries: readonly SessionSummary[]): SessionSummary[] {
  return summaries.filter((s) => s.status === 'working' || s.status === 'waiting' || (s.status === 'idle' && (s.runningTasks ?? 0) > 0))
}

export function shouldPreventQuit(summaries: readonly SessionSummary[]): boolean {
  return busySessions(summaries).length > 0
}

export interface QuitGuardDeps {
  list(): SessionSummary[]
  /** SessionManager.quitAll: interrupts and marks resumable. */
  quitAll(): Promise<void>
  /** Emits `app:quit-requested` to the renderer (creating a window first when none is open). */
  showDialog(busy: SessionSummary[]): void
  quit(): void
  /** Slice 50: the quit dialog was cancelled (a pending Restart now must not reopen at a later quit). */
  onCancel?(): void
}

/**
 * Decision 22. `before-quit` is prevented while sessions are busy and the renderer shows the dialog; `confirm()` then
 * interrupts everything and quits for real. A second quit while the dialog is open quits anyway: the sessions then
 * stay `working` in the database and become `interrupted` at the next start (SqliteSessionRepository).
 */
export class QuitGuard {
  private dialogOpen = false
  private confirmed = false

  constructor(private readonly deps: QuitGuardDeps) {}

  onBeforeQuit(event: { preventDefault(): void }): void {
    if (this.confirmed) return
    if (this.dialogOpen) {
      this.confirmed = true
      return
    }
    const busy = busySessions(this.deps.list())
    if (busy.length === 0) return
    event.preventDefault()
    this.dialogOpen = true
    this.deps.showDialog(busy)
  }

  async confirm(): Promise<void> {
    try {
      await this.deps.quitAll()
    } finally {
      this.confirmed = true
      this.dialogOpen = false
      this.deps.quit()
    }
  }

  cancel(): void {
    this.dialogOpen = false
    this.deps.onCancel?.()
  }
}
