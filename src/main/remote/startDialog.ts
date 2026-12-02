import type { SessionSummary } from '../../shared/contracts'
import type { RemoteHostEntry } from '../../shared/remote'
import type { Inline } from './inline'
import type { FullState, RemoteWatch } from './watch'

/**
 * Slice 135a (P5, P9, decisions 1571, 1575): while the start dialog is open it holds the one full connection to the chosen Mac and gives
 * it back at `end`. Pure of Electron.
 */
export interface StartDialogDeps {
  watch: Pick<RemoteWatch, 'setFull' | 'invoke'>
  inline: Pick<Inline, 'target' | 'suspend'>
  hostName(hostId: string): string
  links: { set(spacePath: string, hostId: string, remotePath: string, at: string): void }
  now(): string
}

export interface StartDialog {
  /** Takes the full connection; resolves when it is live, rejects with the reason (or `Cancelled.` when another open or `end` came first). */
  open(hostId: string): Promise<void>
  /** Gives the full connection back to the inline session's Mac (or none). */
  end(): void
  /** The state of a full connection (from the watch). */
  onFull(host: RemoteHostEntry, state: FullState, error: string | null): void
  call(hostId: string, channel: string, args: unknown[]): Promise<unknown>
  start(hostId: string, input: { spacePath: string; profileId: string; projectPath: string }): Promise<SessionSummary>
}

interface Waiter {
  hostId: string
  resolve(): void
  reject(error: Error): void
}

export function createStartDialog(deps: StartDialogDeps): StartDialog {
  let dialogHost: string | null = null
  let waiter: Waiter | null = null
  const lastState = new Map<string, FullState>()

  const cancelWaiter = (): void => {
    const w = waiter
    waiter = null
    w?.reject(new Error('Cancelled.'))
  }

  const call = (hostId: string, channel: string, args: unknown[]): Promise<unknown> => {
    if (dialogHost !== hostId) return Promise.reject(new Error(`Not connected to ${deps.hostName(hostId)}.`))
    return deps.watch.invoke(hostId, channel, args)
  }

  return {
    open(hostId) {
      cancelWaiter()
      dialogHost = hostId
      const target = deps.inline.target()
      if (target !== null && target.hostId !== null && target.hostId !== hostId) {
        deps.inline.suspend() // P9
        lastState.delete(target.hostId) // demoted: the watch tells it nothing, so its last state is stale from now on
      }
      deps.watch.setFull(hostId)
      if (target !== null && target.hostId === hostId && lastState.get(hostId) === 'open') return Promise.resolve()
      return new Promise<void>((resolve, reject) => {
        waiter = { hostId, resolve, reject }
      })
    },

    end() {
      cancelWaiter()
      const held = dialogHost
      dialogHost = null
      const t = deps.inline.target()
      const back = t !== null && t.hostId !== null ? t.hostId : null
      if (held !== null && held !== back) lastState.delete(held) // the full connection moves away from it: its last state goes stale
      deps.watch.setFull(back)
    },

    onFull(host, state, error) {
      lastState.set(host.id, state)
      const w = waiter
      if (w === null || w.hostId !== host.id) return
      if (state === 'open') {
        waiter = null
        w.resolve()
      } else if (state === 'failed') {
        waiter = null
        w.reject(new Error(error ?? `${deps.hostName(host.id)} is not reachable.`))
      }
    },

    call,

    async start(hostId, input) {
      const summary = (await call(hostId, 'sessions:start', [{ profileId: input.profileId, projectPath: input.projectPath }])) as SessionSummary
      deps.links.set(input.spacePath, hostId, input.projectPath, deps.now())
      return summary
    }
  }
}

let instance: StartDialog | null = null
/** The start dialog of the running app (set by `startRemoteWatch`); null before it and on Windows. */
export const startDialogInstance = (): StartDialog | null => instance
export function setStartDialogInstance(next: StartDialog | null): void {
  instance = next
}
