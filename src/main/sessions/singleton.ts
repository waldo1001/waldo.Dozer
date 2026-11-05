import { BrowserWindow } from 'electron'
import { sessionsRepo } from '../db'
import { getAuthService } from '../ipc/auth'
import { emitEvent } from '../ipc/registry'
import { handleAuthFailure } from '../overview/authFailure'
import { TitleService } from '../overview/titles'
import { bundledClaudePath } from '../platform/cli'
import { log } from '../platform/log'
import { getLoginShellPath } from '../profiles/loginShell'
import { SessionManager } from './manager'
import { getProfile } from './profileLookup'
import { realSdkClient, type SdkClient } from './sdkClient'
import { interruptStaleSessions, SqliteSessionRepository } from './sqliteRepository'
import type { SessionSummary } from '../../shared/contracts'

let manager: SessionManager | undefined
let sdkOverride: SdkClient | undefined
const summaryListeners = new Set<(summary: SessionSummary) => void>()

/** Slice 08: the dev fake SDK (CLAUNES_FAKE_SDK=1) replaces the real one before the first session starts. */
export function useSdkClient(client: SdkClient): void {
  sdkOverride = client
}

export function currentSdk(): SdkClient {
  return sdkOverride ?? realSdkClient
}

/** Slice 08: main-process observers of every published summary (notifications, dock badge). Returns an unsubscribe. */
export function onSessionSummary(listener: (summary: SessionSummary) => void): () => void {
  summaryListeners.add(listener)
  return () => summaryListeners.delete(listener)
}

/** The one session manager of the app, created on first use so importing this module has no side effects. */
export function sessionManager(): SessionManager {
  if (!manager) {
    // Decision 22: sessions that were working or waiting when the last run ended become interrupted and resumable.
    const interrupted = interruptStaleSessions(sessionsRepo)
    if (interrupted.length > 0) log('info', 'sessions', 'marked sessions of the previous run as interrupted', { count: interrupted.length })
    const titles = new TitleService({
      sdk: currentSdk,
      getProfile,
      claudePath: bundledClaudePath(),
      loginShellPath: getLoginShellPath,
      apply: (id, title) => {
        manager?.setGeneratedTitle(id, title)
      }
    })
    manager = new SessionManager({
      sdk: { start: (params) => currentSdk().start(params) },
      getProfile,
      repository: new SqliteSessionRepository(sessionsRepo),
      emit: (event, payload) => {
        emitEvent(() => BrowserWindow.getAllWindows(), event, payload)
        if (event === 'session:summary') {
          for (const listener of summaryListeners) {
            try {
              listener(payload as SessionSummary)
            } catch (error) {
              log('warn', 'overview', 'summary listener failed', { error: String(error) })
            }
          }
        }
      },
      claudePath: bundledClaudePath(),
      loginShellPath: getLoginShellPath,
      onTurnFinished: (info) => titles.onTurnFinished(info),
      onAuthFailure: (profileId) => void handleAuthFailure(profileId, getAuthService())
    })
  }
  return manager
}
