import type { SessionId, SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { errorText } from '../remote/useRemote'

/** Slice 126b: what the overview's first load tells the provider. */
export interface OverviewLoadSinks {
  /** A load starts: the provider forgets the error of the one before. */
  onStart(): void
  onList(list: SessionSummary[]): void
  onListError(message: string): void
  onChatFolder(folder: string): void
  onFakeSdk(on: boolean): void
}

/**
 * The overview's list, chat folder and diagnostics (slice 126b, P6, P7). A rejected list is reported, not swallowed. When the window shows
 * a host and the connection comes back to `attached` (a transition into it) while the list has not arrived or failed, everything is taken again, the way
 * `watchSessionEvents` re-snapshots. Only the newest load's answer counts. A rejected chat folder keeps a known one.
 * Returns `reload` (Try again) and `stop`.
 */
export function startOverviewLoad(sinks: OverviewLoadSinks): { reload(): void; stop(): void } {
  let gone = false
  let seq = 0
  let listLoaded = false
  let failed = false
  let folderKnown = false
  const load = (): void => {
    const mine = ++seq
    failed = false
    sinks.onStart()
    api.sessions.list().then(
      (list) => {
        if (gone || mine !== seq) return
        listLoaded = true
        sinks.onList(list)
      },
      (error: unknown) => {
        if (gone || mine !== seq) return
        failed = true
        sinks.onListError(errorText(error))
      }
    )
    api.diagnostics.get().then(
      (d) => {
        if (!gone) sinks.onFakeSdk(d.fakeSdk === true)
      },
      () => undefined
    )
    api.sessions.chatFolder().then(
      (folder) => {
        if (gone) return
        folderKnown = true
        sinks.onChatFolder(folder)
      },
      () => {
        if (!gone && !folderKnown) sinks.onChatFolder('')
      }
    )
  }
  load()
  // Only a transition INTO attached retakes: main also sends `attached` when this Mac's waiting count changes, and a load in flight is
  // not restarted (a dropped connection rejects it, which sets `failed`, and the next real attached retakes).
  let last: string | null = null
  const off = api.on('remote:status', (status) => {
    const was = last
    last = status.state
    if (gone || status.state !== 'attached' || was === null || was === 'attached' || (listLoaded && !failed)) return
    load()
  })
  return {
    reload: () => {
      if (!gone) load()
    },
    stop: () => {
      gone = true
      off()
    }
  }
}

/** Slice 126b (P6): a notification's session id is opened only when it is in the list. */
export function isListedSession(summaries: SessionSummary[], id: SessionId): boolean {
  return summaries.some((s) => s.id === id)
}
