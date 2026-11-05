import { BrowserWindow } from 'electron'
import { sessionsRepo } from '../db'
import { getAuthService } from '../ipc/auth'
import { emitEvent } from '../ipc/registry'
import { handleAuthFailure } from '../overview/authFailure'
import { TitleService } from '../overview/titles'
import { bundledClaudePath } from '../platform/cli'
import { log } from '../platform/log'
import { paths } from '../platform/paths'
import { getProfileStore } from '../profiles/instance'
import { getLoginShellPath } from '../profiles/loginShell'
import { ensureSetupDir } from '../setups/build'
import { readJsonFile } from '../setups/options'
import { SessionManager } from './manager'
import { getProfile as getStoredProfile } from './profileLookup'
import { realSdkClient, type SdkClient } from './sdkClient'
import { interruptStaleSessions, SqliteSessionRepository } from './sqliteRepository'
import type { Account, AccountId, Profile, ProfileId, SessionSummary } from '../../shared/contracts'

// TODO(14a): this adapter stands in until the profile store has accounts. Replace `getProfile`/`getAccount` with the
// store's, and `readMcpServerConfigs` with 14a's reader (src/main/mcp), then delete this block.
/** Until 14a: every stored profile is its own account (same id, its own config dir), so nothing is shared across profiles yet. */
function getProfile(id: ProfileId): Profile {
  const profile = getStoredProfile(id)
  return profile.accountId ? profile : { ...profile, accountId: profile.id }
}

function getAccount(id: AccountId): Account | undefined {
  const profile = getProfileStore().get(id)
  if (!profile) return undefined
  return {
    id: profile.id,
    label: profile.name,
    configDir: profile.configDir,
    lastAccountEmail: profile.lastAccountEmail,
    lastAuthState: profile.lastAuthState,
    lastAuthCheckedAt: profile.lastAuthCheckedAt,
    createdAt: profile.createdAt,
    deletedAt: profile.deletedAt
  }
}

const readMcpServerConfigs = (): Record<string, unknown> => ({})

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
      getAccount,
      claudePath: bundledClaudePath(),
      loginShellPath: getLoginShellPath,
      apply: (id, title) => {
        manager?.setGeneratedTitle(id, title)
      }
    })
    manager = new SessionManager({
      sdk: { start: (params) => currentSdk().start(params) },
      getProfile,
      getAccount,
      readMcpServerConfigs,
      setup: {
        sourceDir: paths.defaultClaudeDir(),
        prepare: (profile) => ensureSetupDir(profile, paths.defaultClaudeDir()),
        readJson: readJsonFile
      },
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
