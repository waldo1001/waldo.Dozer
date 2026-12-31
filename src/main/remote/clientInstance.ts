import { spawn } from 'node:child_process'
import { hostname } from 'node:os'
import { promises as fsPromises } from 'node:fs'
import { app, BrowserWindow, dialog, powerMonitor } from 'electron'
import type { SessionSummary } from '../../shared/contracts'
import { isTestCopy, windowTitle } from '../../shared/testCopy'
import type { RemoteHostEntry, RemoteStatus } from '../../shared/remote'
import { classOf } from '../../shared/remoteClasses'
import { emitEvent, sendToWindows, setWindowGate } from '../ipc/registry'
import { apiRouter, type ApiHandler, type Forwarder } from '../ipc/router'
import { log } from '../platform/log'
import { mainWindow } from '../platform/mainWindow'
import { paths } from '../platform/paths'
import { loginShellPathNow } from '../profiles/loginShell'
import { browserPages } from '../browser/instance'
import { openDiffWindow } from '../git/diffWindow'
import { createRemoteClient, type RemoteClient, type SshChild } from './client'
import { addHost, loadHosts, removeHost, setAttached } from './hosts'
import { deviceWord } from '../../shared/device'
import { remoteClientSupported } from './clientPlatform'
import { asSshChild, sshArgs, sshBinary, sshEnv } from './ssh'
import { createVariants } from './variants'
import { peersChanged, registerLinkSide, serveLink } from './peersInstance'
import { inlineInstance, windowGateFor, type InlineRoute, type InlineRouter } from './inline'

/**
 * B3.8: the forwarder of the router. While the window shows this Mac it leaves every call to the local handler; while it shows a host, by class: `local`
 * stays here, `off` and an unserved `variant` reject, `forwarded` goes to the host. A synchronous throw (a channel with no class, a broken client)
 * becomes a rejection: the router must never throw into a window's call.
 *
 * Slice 128a (decision 1502): before that, a call whose first argument is the id of the session open inline is routed by `inline`: to the other
 * Mac that session lives on (the class still counts, the variants of `inlineVariants` use that Mac), or left local (This Mac's session while the
 * window shows a host, decision 1508). Every other call follows the rules above.
 */
export function forwarderFor(client: RemoteClient, variants: Record<string, ApiHandler> = {}, inline: InlineRouter | null = null, inlineVariants: Record<string, ApiHandler> = {}): Forwarder {
  const byClass = (channel: string, args: unknown[], host: string, table: Record<string, ApiHandler>, forwarded: () => Promise<unknown>): Promise<unknown> | undefined => {
    switch (classOf(channel)) {
      case 'local':
        return undefined
      case 'off':
        return Promise.reject(new Error(`Not available on ${host}.`))
      case 'variant': {
        const variant = table[channel]
        if (variant === undefined) return Promise.reject(new Error(`Not available on ${host}.`))
        return Promise.resolve().then(() => variant(...args))
      }
      case 'forwarded':
        return forwarded()
    }
  }
  return (channel, args) => {
    try {
      const status = client.status()
      const routed: InlineRoute | null = inline ? inline.route(channel, args, { showsHost: status.showsHost, hostId: status.showsHost ? status.hostId : null }) : null
      if (routed !== null) {
        if (routed.kind === 'local') return undefined
        return byClass(channel, args, routed.name, inlineVariants, () => routed.invoke(channel, args))
      }
      if (!status.showsHost) return undefined
      const host = status.name ?? 'the host'
      return byClass(channel, args, host, variants, () => (status.state === 'attached' ? client.invoke(channel, args) : Promise.reject(new Error(`Not connected to ${host}.`))))
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }
  }
}

let client: RemoteClient | null = null
const testCopy = isTestCopy(process.env)

/** B6.4: the main window last finished loading while the state was `attached`. */
let loadedWhileAttached = false
/** B6.7: the count of this Mac's own waiting sessions, kept by `startOverview` through `setLocalWaiting`. */
let localWaitingCount = 0

type StatusListener = (status: RemoteStatus) => void
type HostEventListener = (event: string, payload: unknown) => void
type CatchUpListener = (sessions: SessionSummary[], hostName: string) => void
const statusListeners = new Set<StatusListener>()
const hostEventListeners = new Set<HostEventListener>()
const catchUpListeners = new Set<CatchUpListener>()

function listen<T>(set: Set<T>, listener: T): () => void {
  set.add(listener)
  return () => {
    set.delete(listener)
  }
}

function each<A extends unknown[]>(set: Set<(...args: A) => void>, ...args: A): void {
  for (const listener of [...set]) {
    try {
      listener(...args)
    } catch (error) {
      log('warn', 'remote', 'a listener of the client failed', { error: error instanceof Error ? error.message : String(error) })
    }
  }
}

/** B6.7: every change of the client's status (the notification rules and the badge follow it). */
export const onRemoteStatus = (listener: StatusListener): (() => void) => listen(statusListeners, listener)
/** B6.7: every forwarded event that arrives from the host (the host's `session:summary`s are planned for notification from here). */
export const onHostEvent = (listener: HostEventListener): (() => void) => listen(hostEventListeners, listener)
/** B6.8: the host's session list of a catch-up, before its summaries are passed on. */
export const onHostCatchUp = (listener: CatchUpListener): (() => void) => listen(catchUpListeners, listener)

function publishStatus(status: RemoteStatus): void {
  emitEvent(() => BrowserWindow.getAllWindows(), 'remote:status', status)
  each(statusListeners, status)
  peersChanged()
}

/** B6.7: `RemoteStatus.localWaiting`; a change emits `remote:status`. */
export function setLocalWaiting(count: number): void {
  if (count === localWaitingCount) return
  localWaitingCount = count
  if (client) publishStatus({ ...client.status(), supported: true })
}

/** A call on the attached host from main (the first attach fills the host's notification map this way). */
export function invokeOnHost(channel: string, args: unknown[]): Promise<unknown> {
  return client ? client.invoke(channel, args) : Promise.reject(new Error('Not connected to the host.'))
}

export const thisMacName = (): string => hostname().replace(/\.local$/i, '')

const unsupported = (): RemoteStatus => ({ supported: false, state: 'detached', showsHost: false, hostId: null, name: null, error: null, detail: null, localWaiting: 0 })

/** The ssh child of B3.3. A test copy runs `DOZER_REMOTE_SSH` and nothing else; the real `ssh` reads its own keys, Dozer never does. */
export function spawnSsh(host: RemoteHostEntry): SshChild {
  const binary = sshBinary(process.env, testCopy)
  if (binary === null) throw new Error('A test copy attaches only through a fake ssh.')
  const args = sshArgs(host.target)
  const env = sshEnv(process.env, loginShellPathNow())
  // The fake ssh of a test copy finds its socket through this one variable; the real ssh gets nothing of the kind.
  const fakeSocket = process.env['DOZER_FAKE_SSH_SOCKET']
  if (testCopy && fakeSocket !== undefined) env['DOZER_FAKE_SSH_SOCKET'] = fakeSocket
  return asSshChild(spawn(binary, args, { env, stdio: ['pipe', 'pipe', 'pipe'] }))
}

/** B3.7: the title while the window shows a host: `Dozer: <name>` (a test copy: its test title, then `: <name>`). */
export function currentWindowTitle(): string {
  const status = client?.status()
  const base = windowTitle(testCopy)
  return status?.showsHost && status.name !== null ? `${base}: ${status.name}` : base
}

/** True while the window shows a host: its own title must then not be replaced by the page's. */
export function windowShowsHost(): boolean {
  return client?.status().showsHost ?? false
}

export interface SwitchDeps {
  /** Every open window and the main one. */
  windows(): Array<{ isMain: boolean; destroyed: boolean; focusable: boolean; close(): void }>
  /** The browser pages shown in the main window go to the parking window (they stay alive). */
  parkPages(): void
  reloadMain(): void
}

/**
 * B3.7: the browser pages of the main window are parked first (a reload does not remove an attached view, and while the window shows a host
 * every `browser:*` call is refused, so the new page could not park them), then every window except the main window closes, then the main
 * window reloads. The built-in browser's parking window (not focusable) stays.
 */
export function switchWindowsWith(deps: SwitchDeps): void {
  try {
    deps.parkPages()
  } catch (error) {
    log('warn', 'remote', 'parking the browser pages failed', { error: error instanceof Error ? error.message : String(error) })
  }
  for (const window of deps.windows()) {
    if (window.isMain || window.destroyed || !window.focusable) continue
    window.close()
  }
  deps.reloadMain()
}

function switchWindows(): void {
  const main = mainWindow()
  switchWindowsWith({
    windows: () =>
      BrowserWindow.getAllWindows().map((window) => ({
        isMain: window === main,
        destroyed: window.isDestroyed(),
        focusable: !window.isDestroyed() && window.isFocusable(),
        close: () => window.close()
      })),
    parkPages: () => browserPages().parkPanelPages(),
    reloadMain: () => {
      if (!main) return
      main.setTitle(currentWindowTitle())
      main.webContents.reload()
    }
  })
}

/** B3: the client of this window. Mac and Windows (slice 149); called once from `main()` before `createWindow()`. */
export function startRemoteClient(): void {
  if (client !== null || !remoteClientSupported()) return
  // B6.3 (P20): the host the window showed at quit; an unknown id is cleared.
  let initialHost: RemoteHostEntry | null = null
  try {
    const stored = loadHosts(paths.remoteHostsFile())
    if (stored.attachedId !== null) {
      initialHost = stored.hosts.find((h) => h.id === stored.attachedId) ?? null
      if (initialHost === null) setAttached(paths.remoteHostsFile(), null)
    }
  } catch (error) {
    log('warn', 'remote', 'the stored host could not be read', { error: error instanceof Error ? error.message : String(error) })
  }
  // B6.4: whether the main window last finished loading while attached decides between a reload and a catch-up in place.
  app.on('browser-window-created', (_event, window) => {
    window.webContents.on('did-finish-load', () => {
      if (window === mainWindow()) loadedWhileAttached = client?.status().state === 'attached'
    })
  })
  const next = createRemoteClient({
    initialHost,
    loadedAttached: () => loadedWhileAttached,
    onCatchUp: (sessions, hostName) => each(catchUpListeners, sessions, hostName),
    spawn: spawnSsh,
    log,
    onLinkCall: (host, method, payload) => serveLink(`entry:${host.id}`, method, payload),
    appVersion: app.getVersion(),
    name: thisMacName(),
    device: deviceWord(process.platform === 'win32'),
    testCopy,
    onEvent: (event, payload) => {
      sendToWindows(event, payload)
      each(hostEventListeners, event, payload)
    },
    onStatus: publishStatus,
    onSwitch: switchWindows,
    saveAttached: (id) => {
      try {
        setAttached(paths.remoteHostsFile(), id)
      } catch (error) {
        log('warn', 'remote', 'the hosts file could not be written', { error: error instanceof Error ? error.message : String(error) })
      }
    },
    localWaiting: () => localWaitingCount,
    setTimer: (fn, ms) => {
      const timer = setTimeout(fn, ms)
      return () => clearTimeout(timer)
    },
    now: () => Date.now()
  })
  client = next
  // Slice 258a: the host the window shows has no watch connection; its link calls go over this one.
  registerLinkSide('client', {
    sources: () => {
      const announced = next.announced()
      const id = next.status().hostId
      const entry = announced === null ? undefined : remoteHosts().find((h) => h.id === id)
      return entry === undefined || announced === null ? [] : [{ key: `entry:${entry.id}`, kind: 'entry', name: entry.name, announced, since: 0 }]
    },
    send: (_sourceKey, method, payload) => next.invoke(`links:${method}`, [payload])
  })
  const variantDeps = {
    saveDialog: async (defaultName: string, filter: { name: string; extensions: string[] }, message?: string) => {
      const options = { defaultPath: defaultName, filters: [filter], ...(message ? { message } : {}), properties: ['createDirectory' as const, 'showOverwriteConfirmation' as const] }
      const window = BrowserWindow.getFocusedWindow()
      const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
      return result.canceled ? undefined : result.filePath
    },
    writeFile: (path: string, data: Buffer | string, options?: { mode: number }) => fsPromises.writeFile(path, data, options),
    openDiffWindow: (path: string, name: string, branch: string | null) => openDiffWindow(path, name, branch)
  }
  // Slice 128a: the registry of the session open inline is made by `startRemoteWatch`; it is looked up per call.
  const inlineRouter: InlineRouter = { route: (channel, args, shown) => inlineInstance()?.route(channel, args, shown) ?? null }
  apiRouter.setForwarder(
    forwarderFor(
      next,
      createVariants({ host: (channel, args) => next.invoke(channel, args), ...variantDeps }),
      inlineRouter,
      createVariants({
        // The variants of the inline session ask the Mac that session lives on (the route of the call picked them).
        host: (channel, args) => inlineInstance()?.invoke(channel, args) ?? Promise.reject(new Error('Not connected to the host.')),
        ...variantDeps
      })
    )
  )
  // B3.8: while the window shows a host, this Mac's own session events do not reach it; the host's arrive through sendToWindows.
  // Slice 128a: the events of the inline This Mac session pass (the gate sees the payload).
  setWindowGate(windowGateFor(() => next.status().showsHost, inlineInstance))
  // B6.2: a woken Mac or an unlocked screen tries again at once.
  powerMonitor.on('resume', () => next.retryNow())
  powerMonitor.on('unlock-screen', () => next.retryNow())
}

/** B3.11: the child ends; `attachedId` stays. */
export function stopRemoteClient(): Promise<void> {
  return client ? client.stop() : Promise.resolve()
}

export function remoteStatus(): RemoteStatus {
  return client ? { ...client.status(), supported: true } : unsupported()
}

export function remoteHosts(): RemoteHostEntry[] {
  return remoteClientSupported() ? loadHosts(paths.remoteHostsFile()).hosts : []
}

export function addRemoteHost(name: string, target: string): RemoteHostEntry[] {
  if (!remoteClientSupported()) throw new Error('Remote hosts need a Mac.')
  return addHost(paths.remoteHostsFile(), name, target)
}

/** Removing the host the window shows (or is connecting to) detaches first (B3.2). */
export async function removeRemoteHost(id: string): Promise<RemoteHostEntry[]> {
  if (!remoteClientSupported()) throw new Error('Remote hosts need a Mac.')
  const status = client?.status()
  if (client && status && status.hostId === id && status.state !== 'detached' && status.state !== 'failed') await client.detach()
  return removeHost(paths.remoteHostsFile(), id)
}

export async function attachRemoteHost(id: string): Promise<RemoteStatus> {
  if (!client || !remoteClientSupported()) throw new Error('Remote hosts need a Mac.')
  const host = loadHosts(paths.remoteHostsFile()).hosts.find((h) => h.id === id)
  if (host === undefined) throw new Error('Unknown host.')
  return { ...(await client.attach(host)), supported: true }
}

export async function detachRemoteHost(): Promise<RemoteStatus> {
  return client ? { ...(await client.detach()), supported: true } : unsupported()
}
