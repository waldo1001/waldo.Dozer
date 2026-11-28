import { app, BrowserWindow, Notification } from 'electron'
import type { SessionId, SessionSummary } from '../../shared/contracts'
import { emitEvent } from '../ipc/registry'
import { log } from '../platform/log'
import { mainWindow } from '../platform/mainWindow'
import { paths } from '../platform/paths'
import { onSessionSummary, sessionManager } from '../sessions/singleton'
import { updateService } from '../updates/instance'
import { join } from 'node:path'
import { dockBadgeText } from './dockBadge'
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

/** Wires notifications (decision 23), the dock badge (24) and the quit guard (22) to the session manager. */
export function startOverview(deps: OverviewDeps): void {
  const manager = sessionManager()
  const prefs = loadNotificationPrefs(join(paths.home(), 'notifications.json'))
  const known = new Map<SessionId, SessionSummary>(manager.list().map((s) => [s.id, s]))
  const countNotifier = createWaitingCountNotifier(process.platform, (count) => emitEvent(() => BrowserWindow.getAllWindows(), 'overview:waiting-count', { count }))
  const refreshBadge = (): void => {
    if (process.platform === 'darwin') app.dock?.setBadge(dockBadgeText([...known.values()]))
    countNotifier.refresh([...known.values()])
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
    if (plan) show(plan, deps)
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
