import { app, BrowserWindow, Notification } from 'electron'
import type { SessionId, SessionSummary } from '../../shared/contracts'
import { emitEvent } from '../ipc/registry'
import { log } from '../platform/log'
import { mainWindow } from '../platform/mainWindow'
import { paths } from '../platform/paths'
import { onSessionSummary, sessionManager } from '../sessions/singleton'
import { updateService } from '../updates/instance'
import { join } from 'node:path'
import { hostClientCount } from '../remote/hostInstance'
import { invokeOnHost, onHostCatchUp, onHostEvent, onRemoteStatus, remoteStatus, setLocalWaiting } from '../remote/clientInstance'
import { badgeCount, catchUpNotice, hostMapRefill, localNotifyAllowed, planWatchNotice } from '../remote/remoteNotices'
import { onWatchChange, onWatchSummary, watchedSessions } from '../remote/watchInstance'
import { waitingCount } from './dockBadge'
import { createWaitingCountNotifier } from './taskbarBadge'
import { loadNotificationPrefs, planNotification, type NotificationPlan } from './notifications'
import { QuitGuard, type QuitGuardDeps } from './quitGuard'
import { viewedIdFor } from './viewed'

let guard: QuitGuard | undefined

export function getQuitGuard(): QuitGuard {
  if (!guard) throw new Error('The quit guard is not running yet')
  return guard
}

export interface OverviewDeps {
  /** Opens (or re-opens) the main window; used when a notification or the quit dialog needs one and all are closed. */
  openWindow(): BrowserWindow
}

function focusWindow(deps: OverviewDeps): BrowserWindow {
  const existing = mainWindow()
  const window = existing ?? deps.openWindow()
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  return window
}

function show(plan: NotificationPlan, deps: OverviewDeps): void {
  log('info', 'overview', 'notification', { sessionId: plan.sessionId, kind: plan.kind, silent: plan.silent })
  if (!Notification.isSupported()) return
  const notification = new Notification({ title: plan.title, body: plan.body, silent: plan.silent })
  notification.on('click', () => {
    const window = focusWindow(deps)
    const send = (): void => emitEvent(() => [window], 'app:select-session', { sessionId: plan.sessionId })
    if (window.webContents.isLoading()) window.webContents.once('did-finish-load', send)
    else send()
  })
  notification.show()
}

/** B6.8: one notice after a catch-up; a click focuses the window. */
function showNotice(notice: { title: string; body: string }, deps: OverviewDeps): void {
  log('info', 'overview', 'catch-up notification', { body: notice.body })
  if (!Notification.isSupported()) return
  const notification = new Notification({ title: notice.title, body: notice.body, silent: false })
  notification.on('click', () => void focusWindow(deps))
  notification.show()
}

/** Slice 127b (decision 1494): a watched session needs the user; a click focuses the window and asks it to switch to that Mac and open the session. */
function showWatchNotice(plan: NonNullable<ReturnType<typeof planWatchNotice>>, deps: OverviewDeps): void {
  log('info', 'overview', 'watch notification', { body: plan.body })
  if (!Notification.isSupported()) return
  const notification = new Notification({ title: plan.title, body: plan.body, silent: false })
  notification.on('click', () => {
    const window = focusWindow(deps)
    const send = (): void => emitEvent(() => [window], plan.click.event, plan.click.payload)
    if (window.webContents.isLoading()) window.webContents.once('did-finish-load', send)
    else send()
  })
  notification.show()
}

/** Wires notifications (decision 23), the dock badge (24) and the quit guard (22) to the session manager. */
export function startOverview(deps: OverviewDeps): void {
  const manager = sessionManager()
  const prefs = loadNotificationPrefs(join(paths.home(), 'notifications.json'))
  const known = new Map<SessionId, SessionSummary>(manager.list().map((s) => [s.id, s]))
  const countNotifier = createWaitingCountNotifier(process.platform, (count) => emitEvent(() => BrowserWindow.getAllWindows(), 'overview:waiting-count', { count }))
  // Slice 122f (B6.7, decisions 1431, 1432): the host's sessions, kept while the window shows the host. They notify through the same
  // rules with a map of their own and count in the badge beside this Mac's.
  const hostKnown = new Map<SessionId, SessionSummary>()
  const showsHost = (): boolean => remoteStatus().showsHost
  const refreshBadge = (): void => {
    const local = [...known.values()]
    const host = [...hostKnown.values()]
    // Slice 127b: the sessions of the hosts watched in the background count too.
    const watched = watchedSessions()
    const count = badgeCount(local, host, showsHost(), watched)
    if (process.platform === 'darwin') app.dock?.setBadge(count > 0 ? String(count) : '')
    countNotifier.refresh([...local, ...(showsHost() ? host : []), ...watched])
    setLocalWaiting(waitingCount(local))
  }
  // B6: a window that finished loading (first load or a reload) draws the badge again.
  if (process.platform === 'win32') {
    app.on('browser-window-created', (_event, window) => window.webContents.on('did-finish-load', () => countNotifier.resend()))
  }
  refreshBadge()
  onSessionSummary((next) => {
    const plan = planNotification(known.get(next.id), next, viewedIdFor(next.id), prefs)
    known.set(next.id, next)
    refreshBadge()
    if (plan && localNotifyAllowed({ showsHost: showsHost(), hostClients: hostClientCount() })) show(plan, deps)
  })

  // Slice 127b (decision 1494): a watched session that newly needs the user, while the window does not show that host.
  onWatchChange(() => refreshBadge())
  onWatchSummary((host, previous, next) => {
    const status = remoteStatus()
    const plan = planWatchNotice(previous, next, host, { prefs, shownHostId: status.showsHost ? status.hostId : null })
    if (plan) showWatchNotice(plan, deps)
  })

  onHostEvent((event, payload) => {
    if (event !== 'session:summary' || !showsHost()) return
    const next = payload as SessionSummary
    const plan = planNotification(hostKnown.get(next.id), next, viewedIdFor(next.id), prefs)
    hostKnown.set(next.id, next)
    refreshBadge()
    if (plan) show(plan, deps)
  })
  // B6.8: the catch-up list replaces the host map; one notice tells how many sessions wait now that did not before, and no
  // per-session notification is made from the list (the summaries that follow find their previous state in the map).
  onHostCatchUp((sessions, hostName) => {
    const notice = catchUpNotice(hostKnown, sessions, hostName, prefs)
    hostKnown.clear()
    for (const session of sessions) hostKnown.set(session.id, session)
    refreshBadge()
    if (notice) showNotice(notice, deps)
  })
  let shown = false
  let stateBefore: string | null = null
  onRemoteStatus((status) => {
    const refill = hostMapRefill(stateBefore, status.state, hostKnown.size)
    stateBefore = status.state
    if (status.showsHost !== shown) {
      shown = status.showsHost
      // The map is emptied when `showsHost` turns false.
      if (!shown) hostKnown.clear()
      refreshBadge()
    }
    // A first attach (or the reload path after a loss) has no catch-up: the host's waiting sessions still count in the badge, quietly.
    if (refill) {
      invokeOnHost('sessions:list', [])
        .then((value) => {
          if (!Array.isArray(value) || !showsHost()) return
          hostKnown.clear()
          for (const session of value as SessionSummary[]) hostKnown.set(session.id, session)
          refreshBadge()
        })
        .catch(() => undefined)
    }
  })

  const quitDeps: QuitGuardDeps = {
    list: () => manager.list(),
    quitAll: () => manager.quitAll(),
    showDialog: (busy) => {
      const send = (window: BrowserWindow): void => emitEvent(() => [window], 'app:quit-requested', { workingSessions: busy })
      const window = mainWindow()
      if (window) {
        focusWindow(deps)
        send(window)
      } else {
        const opened = deps.openWindow()
        opened.webContents.once('did-finish-load', () => setTimeout(() => send(opened), 300))
      }
    },
    quit: () => app.quit(),
    // Slice 50: a cancelled quit dialog also cancels a pending Restart now.
    onCancel: () => updateService()?.clearReopen()
  }
  guard = new QuitGuard(quitDeps)
  app.on('before-quit', (event) => guard?.onBeforeQuit(event))
}
