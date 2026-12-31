import { app, BrowserWindow, powerMonitor } from 'electron'
import type { SessionSummary } from '../../shared/contracts'
import { isTestCopy } from '../../shared/testCopy'
import type { RemoteHostEntry, RemoteOpenGroup, RemoteOperatorGroup } from '../../shared/remote'
import { emitEvent, sendToWindows } from '../ipc/registry'
import { log } from '../platform/log'
import { onSessionSummary, sessionManager } from '../sessions/singleton'
import { onRemoteStatus, remoteHosts, remoteStatus, spawnSsh, thisMacName } from './clientInstance'
import { deviceWord } from '../../shared/device'
import { remoteClientSupported } from './clientPlatform'
import { createInline, inlineInstance, parseInlineTarget, setInlineInstance } from './inline'
import { createStartDialog, setStartDialogInstance, startDialogInstance } from './startDialog'
import { spaceLinksRepo } from '../db/repositories'
import { createRemoteWatch, type RemoteWatch } from './watch'
import { peersChanged, registerLinkEntries, registerLinkSide, serveLink } from './peersInstance'

/** The local manager's changes reach the groups (This Mac, while attached) at most this often. */
const LOCAL_COALESCE_MS = 250

let watch: RemoteWatch | null = null
let localTimer: NodeJS.Timeout | null = null
let lastOperators = '[]'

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

/** Slice 215 (B3.4): `remote.operators()`; empty before the watch started, and while the window shows a host (that host's operators are the section itself). */
export function remoteOperators(): RemoteOperatorGroup[] {
  return watch && !remoteStatus().showsHost ? watch.operatorGroups() : []
}

/** Slice 215 (B3.4): `remote:operators`, only when the groups differ from the last ones told (a session summary changes `onChange` often). */
function emitOperators(): void {
  const groups = remoteOperators()
  const signature = JSON.stringify(groups)
  if (signature === lastOperators) return
  lastOperators = signature
  emitEvent(() => BrowserWindow.getAllWindows(), 'remote:operators', groups)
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
  const hosts = remoteHosts()
  watch.sync(hosts, status.showsHost ? status.hostId : null)
  // Slice 128a: an inline session whose host went away, became the shown side, or whose window no longer shows a host, ends.
  inlineInstance()?.prune(hosts.map((h) => h.id), { showsHost: status.showsHost, hostId: status.hostId })
}

/** `remote.setInline` (slice 128a). */
export function setRemoteInline(target: unknown): void {
  const inline = inlineInstance()
  if (!inline) throw new Error('Remote hosts need a Mac.')
  inline.set(parseInlineTarget(target))
}

function dialog(): NonNullable<ReturnType<typeof startDialogInstance>> {
  const d = startDialogInstance()
  if (!d) throw new Error('Remote hosts need a Mac.')
  return d
}

/** Slice 135: the start dialog's methods (the `remote` IPC group validates the host id). */
export function remoteDialogOpen(hostId: string): Promise<void> {
  const d = dialog()
  if (!remoteHosts().some((h) => h.id === hostId)) return Promise.reject(new Error('Unknown host.')) // else the wait would never end
  return d.open(hostId)
}
export function remoteDialogEnd(): void {
  startDialogInstance()?.end()
}
export const remoteDialogCall = (hostId: string, channel: string, args: unknown[]): Promise<unknown> => dialog().call(hostId, channel, args)
export const remoteStartOnHost = (hostId: string, input: { spacePath: string; profileId: string; projectPath: string }): Promise<SessionSummary> => dialog().start(hostId, input)

export function retryRemoteWatch(hostId: string): void {
  watch?.retry(hostId)
}

/** Slice 127b (P4): one watch connection per host while the app runs, after `startRemoteClient()`. Mac and Windows. */
export function startRemoteWatch(): void {
  if (watch !== null || !remoteClientSupported()) return
  watch = createRemoteWatch({
    spawn: spawnSsh,
    appVersion: app.getVersion(),
    name: thisMacName(),
    device: deviceWord(process.platform === 'win32'),
    testCopy: isTestCopy(process.env),
    setTimer: (fn, ms) => {
      const timer = setTimeout(fn, ms)
      return () => clearTimeout(timer)
    },
    now: () => Date.now(),
    log,
    onLinkCall: (host, method, payload) => serveLink(`entry:${host.id}`, method, payload),
    onChange: () => {
      peersChanged()
      emitOpen()
      emitOperators()
      for (const listener of [...changeListeners]) listener()
    },
    onSummary: (host, previous, next) => {
      for (const listener of [...summaryListeners]) listener(host, previous, next)
    },
    onFull: (host, state, error) => {
      inlineInstance()?.onFull(host, state, error)
      startDialogInstance()?.onFull(host, state, error) // slice 135: the start dialog's hold
    },
    onFullEvent: (host, event, payload) => inlineInstance()?.onFullEvent(host, event, payload)
  })
  // Slice 258a: one link source per host whose connection is live, and the labels of Settings.
  registerLinkEntries(remoteHosts)
  registerLinkSide('watch', {
    sources: () =>
      remoteHosts().flatMap((h) => {
        const announced = watch?.announced(h.id) ?? null
        return announced === null ? [] : [{ key: `entry:${h.id}`, kind: 'entry' as const, name: h.name, announced, since: 0 }]
      }),
    send: (sourceKey, method, payload) => watch!.link(sourceKey.slice('entry:'.length), method, payload)
  })
  // Slice 128a (decisions 1502-1510): the session open inline, its routing and its status.
  setInlineInstance(
    createInline({
      watch,
      hostName: (hostId) => remoteHosts().find((h) => h.id === hostId)?.name ?? 'the host',
      emit: (state) => emitEvent(() => BrowserWindow.getAllWindows(), 'remote:inline', state),
      send: sendToWindows,
      device: deviceWord(process.platform === 'win32'),
      shownHostId: () => {
        const status = remoteStatus()
        return status.showsHost ? status.hostId : null
      }
    })
  )
  // Slice 135 (P5): the start dialog beside the inline registry; both take the one full connection.
  const inline = inlineInstance()!
  setStartDialogInstance(
    createStartDialog({
      watch,
      inline,
      hostName: (hostId) => remoteHosts().find((h) => h.id === hostId)?.name ?? 'the host',
      links: spaceLinksRepo,
      now: () => new Date().toISOString()
    })
  )
  onRemoteStatus(() => syncRemoteWatch())
  // 122f (B6.2): a woken Mac or an unlocked screen tries again at once, and checks the live connections.
  powerMonitor.on('resume', () => watch?.wake())
  powerMonitor.on('unlock-screen', () => watch?.wake())
  // While attached, This Mac's open sessions are a group: its changes reach the window, coalesced.
  onSessionSummary((summary) => {
    // Slice 128b (rule 12): the inline This Mac session's summary reaches the window as `remote:inline-summary` (the window gate drops its `session:summary`).
    inlineInstance()?.onLocalSummary(summary)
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
