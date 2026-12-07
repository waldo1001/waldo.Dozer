import { BrowserWindow, app, dialog, nativeTheme } from 'electron'
import { join } from 'node:path'
import { sessionsRepo } from '../db'
import { emitEvent } from '../ipc/registry'
import { isViewedSession } from '../overview/viewed'
import { mainWindow } from '../platform/mainWindow'
import { chatFolder } from '../sessions/chat'
import { isChatPath } from '../../shared/chat'
import { pageAppearance } from '../../shared/browser'
import { getProfileStore } from '../profiles/instance'
import { appSettings } from '../appSettings/instance'
import { sweepStaging } from './downloads'
import { ElectronPageHost } from './electronHost'
import { confirmLeave } from './leaveDialog'
import { jarOwnerOf, type JarOwner } from './jar'
import { setAppearanceRefresher } from './appearance'
import { BrowserPages } from './pages'
import { pointerColors } from './pointer'
import { browserWindowOf, closeBrowserWindow, openBrowserWindow } from './window'
import { browserServer, type BrowserPort } from './server'
import type { SessionSummary } from '../../shared/contracts'

/** Slice 112: the one `BrowserPages` of the app, made on first use so importing this module has no side effects. */

export { jarOwnerOf }

let pages: BrowserPages | undefined

const summaryOf = (sessionId: string): SessionSummary | undefined => sessionsRepo.get(sessionId)
const isChat = (summary: SessionSummary): boolean => isChatPath(summary.projectPath, chatFolder())

/** Decision 1292: downloads are written here until the user answers; app temp data under Electron's userData, never in a project folder. */
const stagingRoot = (): string => join(app.getPath('userData'), 'browser-downloads')

/** B6.8: at app start whatever an earlier run left staged is removed, like the run files (decision 80). */
export function sweepBrowserStaging(): void {
  sweepStaging(stagingRoot())
}

export function browserPages(): BrowserPages {
  const created = pages === undefined
  pages ??= new BrowserPages({
    host: new ElectronPageHost({ mainWindow, ownWindow: browserWindowOf }),
    ownerOf: (sessionId): JarOwner | null => {
      const summary = summaryOf(sessionId)
      return summary ? jarOwnerOf(summary, isChat(summary)) : null
    },
    downloadDirOf: (sessionId) => {
      const summary = summaryOf(sessionId)
      return summary && !isChat(summary) ? join(summary.projectPath, 'downloads') : null
    },
    // 155 (B5.1, P5): a chat, or a session without a profile, is standard; else the mode of its profile.
    modeOf: (sessionId) => {
      try {
        const summary = summaryOf(sessionId)
        if (!summary || !summary.profileId || isChat(summary)) return 'standard'
        return pageAppearance(getProfileStore().get(summary.profileId)?.browserMode)
      } catch {
        return 'standard'
      }
    },
    stagingRoot: stagingRoot(),
    isViewed: isViewedSession,
    window: {
      open: (sessionId, onClosed) => openBrowserWindow(sessionId, summaryOf(sessionId)?.title ?? 'Session', onClosed),
      close: closeBrowserWindow
    },
    publish: (event, payload) => emitEvent(() => BrowserWindow.getAllWindows(), event, payload),
    pointerColors: () => pointerColors(appSettings(), nativeTheme.shouldUseDarkColors),
    // 148 (B7): the dialog of waldo's toolbar, over the main window or the session's own browser window; a test copy never shows it.
    confirmLeave: (sessionId, window) =>
      confirmLeave(window === 'main' ? mainWindow() : browserWindowOf(sessionId), process.env, (parent, box) => (parent ? dialog.showMessageBox(parent, box) : dialog.showMessageBox(box)))
  })
  // 155 (B5.5): only a created module can be refreshed; a profile saved before any page exists makes nothing.
  if (created) setAppearanceRefresher(() => pages!.refreshAppearance())
  return pages
}

/** What `singleton.ts` hands to the session manager (B5.1, B5.4). */
export function browserPort(): BrowserPort {
  return {
    serverFor: (sessionId, opts) => browserServer(browserPages(), sessionId, opts),
    close: (sessionId) => browserPages().close(sessionId)
  }
}
