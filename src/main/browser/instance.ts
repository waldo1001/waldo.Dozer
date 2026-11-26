import { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { sessionsRepo } from '../db'
import { emitEvent } from '../ipc/registry'
import { isViewedSession } from '../overview/viewed'
import { mainWindow } from '../platform/mainWindow'
import { chatFolder } from '../sessions/chat'
import { isChatPath } from '../../shared/chat'
import { ElectronPageHost } from './electronHost'
import { jarOwnerOf, type JarOwner } from './jar'
import { BrowserPages } from './pages'
import { browserServer, type BrowserPort } from './server'
import type { SessionSummary } from '../../shared/contracts'

/** Slice 112: the one `BrowserPages` of the app, made on first use so importing this module has no side effects. */

export { jarOwnerOf }

let pages: BrowserPages | undefined

const summaryOf = (sessionId: string): SessionSummary | undefined => sessionsRepo.get(sessionId)
const isChat = (summary: SessionSummary): boolean => isChatPath(summary.projectPath, chatFolder())

export function browserPages(): BrowserPages {
  pages ??= new BrowserPages({
    host: new ElectronPageHost({ mainWindow }),
    ownerOf: (sessionId): JarOwner | null => {
      const summary = summaryOf(sessionId)
      return summary ? jarOwnerOf(summary, isChat(summary)) : null
    },
    downloadDirOf: (sessionId) => {
      const summary = summaryOf(sessionId)
      return summary && !isChat(summary) ? join(summary.projectPath, 'downloads') : null
    },
    isViewed: isViewedSession,
    publish: (event, payload) => emitEvent(() => BrowserWindow.getAllWindows(), event, payload)
  })
  return pages
}

/** What `singleton.ts` hands to the session manager (B5.1, B5.4). */
export function browserPort(): BrowserPort {
  return {
    serverFor: (sessionId, opts) => browserServer(browserPages(), sessionId, opts),
    close: (sessionId) => browserPages().close(sessionId)
  }
}
