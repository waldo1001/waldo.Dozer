import { app, BrowserWindow, powerMonitor } from 'electron'
import type { SessionSummary } from '../../shared/contracts'
import { isTestCopy } from '../../shared/testCopy'
import type { RemoteHostEntry, RemoteOpenGroup } from '../../shared/remote'
import { emitEvent } from '../ipc/registry'
import { log } from '../platform/log'
import { onSessionSummary, sessionManager } from '../sessions/singleton'
import { onRemoteStatus, remoteHosts, remoteStatus, spawnSsh, thisMacName } from './clientInstance'
import { remoteSupported } from './hostInstance'
import { createRemoteWatch, type RemoteWatch } from './watch'

/** The local manager's changes reach the groups (This Mac, while attached) at most this often. */
const LOCAL_COALESCE_MS = 250

let watch: RemoteWatch | null = null
let localTimer: NodeJS.Timeout | null = null

type SummaryListener = (host: RemoteHostEntry, previous: SessionSummary | undefined, next: SessionSummary) => void
const summaryListeners = new Set<SummaryListener>()
const changeListeners = new Set<() => void>()

/** Slice 127b (decision 1494): every `session:summary` a watched host sent (the notices of `runtime.ts` plan from here). */
export function onWatchSummary(listener: SummaryListener): () => void {
  summaryListeners.add(listener)
  return () => summaryListeners.delete(listener)
}

/** Slice 127b: the watched groups changed (the dock badge counts them). */
export function onWatchChange(listener: () => void): () => void {
  changeListeners.add(listener)
  return () => changeListeners.delete(listener)
}

/** This Mac's own sessions while the window shows a host (the group `This Mac`), else null. */
function thisMac(): SessionSummary[] | null {
  return remoteStatus().showsHost ? sessionManager().list() : null
}

/** `remote.open()`: empty before the watch started (Windows, or before `startRemoteWatch`). */
export function remoteOpen(): RemoteOpenGroup[] {
  return watch ? watch.groups(thisMac()) : []
}

function emitOpen(): void {
  emitEvent(() => BrowserWindow.getAllWindows(), 'remote:open', remoteOpen())
}

/** Every open session of every watched host, for the dock badge. */
export function watchedSessions(): SessionSummary[] {
  return watch ? watch.sessions() : []
}

/** The hosts of Settings and the shown host went through here: starts and ends connections. Called from the `remote` IPC group and on every status change. */
export function syncRemoteWatch(): void {
  if (!watch) return
  const status = remoteStatus()
  watch.sync(remoteHosts(), status.showsHost ? status.hostId : null)
}

export function retryRemoteWatch(hostId: string): void {
  watch?.retry(hostId)
}

/** Slice 127b (P4): one watch connection per host while the app runs, after `startRemoteClient()`. Mac only. */
export function startRemoteWatch(): void {
  if (watch !== null || !remoteSupported()) return
  watch = createRemoteWatch({
    spawn: spawnSsh,
    appVersion: app.getVersion(),
    name: thisMacName(),
    testCopy: isTestCopy(process.env),
    setTimer: (fn, ms) => {
      const timer = setTimeout(fn, ms)
      return () => clearTimeout(timer)
    },
    now: () => Date.now(),
    log,
    onChange: () => {
      emitOpen()
      for (const listener of [...changeListeners]) listener()
    },
    onSummary: (host, previous, next) => {
      for (const listener of [...summaryListeners]) listener(host, previous, next)
    }
  })
  onRemoteStatus(() => syncRemoteWatch())
  // 122f (B6.2): a woken Mac or an unlocked screen tries again at once, and checks the live connections.
  powerMonitor.on('resume', () => watch?.wake())
  powerMonitor.on('unlock-screen', () => watch?.wake())
  // While attached, This Mac's open sessions are a group: its changes reach the window, coalesced.
  onSessionSummary(() => {
    if (localTimer !== null || !remoteStatus().showsHost) return
    localTimer = setTimeout(() => {
      localTimer = null
      emitOpen()
    }, LOCAL_COALESCE_MS)
    localTimer.unref()
  })
  syncRemoteWatch()
}

/** At quit: every watch child ends (SIGTERM, SIGKILL after 3 s). */
export function stopRemoteWatch(): Promise<void> {
  if (localTimer !== null) clearTimeout(localTimer)
  localTimer = null
  return watch ? watch.stop() : Promise.resolve()
}
