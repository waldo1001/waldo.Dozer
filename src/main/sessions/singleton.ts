import { app, BrowserWindow } from 'electron'
import { appSettings } from '../appSettings/instance'
import { getDb, sessionsRepo } from '../db'
import { getAuthService } from '../ipc/auth'
import { createBrainActivity } from '../brain/activity'
import { createBrainChangeNotifier } from '../brain/changed'
import { emitEvent } from '../ipc/registry'
import { handleAuthFailure } from '../overview/authFailure'
import { TitleService } from '../overview/titles'
import { bundledClaudePath } from '../platform/cli'
import { log } from '../platform/log'
import { operatorStore } from '../operators/instance'
import { operatorMemoryPort } from '../operators/memory/instance'
import { operatorProvidersPort } from '../operators/providers/instance'
import { operatorReachPort } from '../operators/reach/instance'
import { paths } from '../platform/paths'
import type { CodexConnection } from '../codex/connection'
import type { CopilotAccountClient } from '../copilot/connection'
import { updatesAllowed } from '../updates/version'
import { getProfileStore } from '../profiles/instance'
import { readAccountServerConfigs } from '../mcp/accountServers'
import { readMcpServerConfigs } from '../mcp/servers'
import { getLoginShellPath } from '../profiles/loginShell'
import { ensureSetupDir } from '../setups/build'
import { readJsonFile } from '../setups/options'
import { copyHandoverFiles } from '../handover/copy'
import { archiveFilesForSession, locateHandoverSource } from '../handover/source'
import { loadSessionHistory } from './history'
import { browserPort } from '../browser/instance'
import { assistantPort } from '../assistant/instance'
import { helpPort } from '../help/instance'
import { makeLinkGrants } from '../sessionLinks/grants'
import { createRemoteNoticeStore } from '../sessionLinks/remoteNotices'
import { createRemoteServe } from '../sessionLinks/remoteServe'
import { remoteLinks, setLinkServe } from '../remote/peersInstance'
import { createSessionLinks } from '../sessionLinks/instance'
import { scheduleRuntime } from '../schedules/instance'
import { SessionManager } from './manager'
import { createStateHistory, type StateHistory } from '../brain/stateHistory'
import { getProfile as getStoredProfile } from './profileLookup'
import { realSdkClient, type SdkClient } from './sdkClient'
import { getUsageMeter } from '../usage/instance'
import { askUsageOnce } from '../usage/usageRun'
import { defaultRunFiles } from '../setups/runFiles'
import { interruptStaleSessions, SqliteSessionRepository } from './sqliteRepository'
import type { Account, AccountId, DozerEvents, SessionSummary } from '../../shared/contracts'
import { operatorOfPath } from '../../shared/operators'

/** Decision 62: the profile store provides profiles and accounts; MCP configs are read at session start (decision 63). */
const getProfile = getStoredProfile
const getAccount = (id: AccountId): Account | undefined => getProfileStore().getAccount(id)

let manager: SessionManager | undefined
let stateHistory: StateHistory | undefined
let sdkOverride: SdkClient | undefined
let codexConnector: ((account: Account) => CodexConnection) | undefined
let copilotOpener: ((account: Account) => CopilotAccountClient) | undefined
// Slice 258b: what this computer answers to the link calls of others. Installed with this module; the manager is built on the first call.
setLinkServe(createRemoteServe({ manager: () => sessionManager(), targets: () => assistantPort().targets() }))
const summaryListeners = new Set<(summary: SessionSummary) => void>()
const taskListeners = new Set<(payload: DozerEvents['session:tasks']) => void>()

/** Slice 08: the dev fake SDK (DOZER_FAKE_SDK=1) replaces the real one before the first session starts. */
export function useSdkClient(client: SdkClient): void {
  sdkOverride = client
}

/** Slice 68: how a Codex session reaches its `codex app-server` (the real one or the dev fake); set at start-up, before the first session. */
export function useCodexConnector(connect: (account: Account) => CodexConnection): void {
  codexConnector = connect
}

/** Slice 74a: how a Copilot session reaches its runtime (the real client or the dev fake); set at start-up, before the first session. */
export function useCopilotOpener(open: (account: Account) => CopilotAccountClient): void {
  copilotOpener = open
}

export function currentSdk(): SdkClient {
  return sdkOverride ?? realSdkClient
}

/** Slice 08: main-process observers of every published summary (notifications, dock badge). Returns an unsubscribe. */
export function onSessionSummary(listener: (summary: SessionSummary) => void): () => void {
  summaryListeners.add(listener)
  return () => summaryListeners.delete(listener)
}

/** Slice 46: main-process observers of every published task list (keep the Mac awake). Returns an unsubscribe. */
export function onSessionTasks(listener: (payload: DozerEvents['session:tasks']) => void): () => void {
  taskListeners.add(listener)
  return () => taskListeners.delete(listener)
}

/** Slice 169a: the one state history of the app (built with the session manager). */
export function getStateHistory(): StateHistory {
  sessionManager()
  return stateHistory!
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
    // Slice 97 (B2, B3.2): one coalescer for every source of `brain:changed`, and the sparks of `read_session` and `wait_for_session`.
    const brainChanged = createBrainChangeNotifier(() => emitEvent(() => BrowserWindow.getAllWindows(), 'brain:changed', {}))
    const brainActivity = createBrainActivity((spark) => emitEvent(() => BrowserWindow.getAllWindows(), 'brain:spark', spark), () => new Date())
    // Slice 169a (A1.3): the 24-hour state history, one per app run; pruned once, here at app start.
    const history = createStateHistory({ db: getDb().db, now: () => new Date(), emit: (change) => emitEvent(() => BrowserWindow.getAllWindows(), 'brain:state', change) })
    stateHistory = history
    // Slice 258b (B4.6): the notices for sends of other computers wait here until that computer takes them.
    const remoteNotices = createRemoteNoticeStore({ call: (name, method, payload) => remoteLinks().call(name, method, payload), log })
    // `true`: a call still waiting on a connection that was replaced must not hold the notices back (decision 2819).
    remoteLinks().onUp((name) => void remoteNotices.flush(name, true))
    try {
      history.prune()
    } catch (error) {
      log('warn', 'brain', 'stateHistory prune failed', { error: error instanceof Error ? error.message : String(error) })
    }
    manager = new SessionManager({
      stateHistory: history,
      remoteLinks: remoteLinks(),
      remoteNotices,
      remoteLinksOn: () => appSettings().remoteLinks, // slice 258c (decision 2821)
      brainChanged: () => brainChanged.notify(),
      promptSuggestions: () => appSettings().promptSuggestions, // slice 150
      sdk: { start: (params) => currentSdk().start(params) },
      getProfile,
      getAccount,
      // Slice 111 (B11): a lasting grant of a connector tool, stored in profiles.json only; a store error throws through to the card.
      addAlwaysAllowedTool: (accountId, tool) => void getProfileStore().addAlwaysAllowedTool(accountId, tool),
      readMcpServerConfigs,
      // Slice 19b (decision 113): the servers added to the account of the session.
      readAccountMcpServers: (accountId) => readAccountServerConfigs(paths.accountMcpFile(accountId)),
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
        } else if (event === 'session:tasks') {
          for (const listener of taskListeners) {
            try {
              listener(payload as DozerEvents['session:tasks'])
            } catch (error) {
              log('warn', 'keepAwake', 'task listener failed', { error: String(error) })
            }
          }
        }
      },
      claudePath: bundledClaudePath(),
      loginShellPath: getLoginShellPath,
      // Slice 63 (P5): only the packaged copy in /Applications passes --chrome, the one rule of the auto-update (slice 50).
      chromeAllowed: process.platform !== 'win32' && updatesAllowed({ isPackaged: app.isPackaged, exePath: process.execPath, env: process.env, platform: process.platform }),
      onTurnFinished: (info) => titles.onTurnFinished(info),
      // Slice 68: Codex sessions run through the Codex runner; the connector is set by `index.ts` (real or fake).
      connectCodex: (account) => {
        if (!codexConnector) throw new Error('Codex is not available.')
        return codexConnector(account)
      },
      // Slice 74a: Copilot sessions run through the Copilot runner; the opener is set by `index.ts` (real or fake).
      openCopilot: (account) => {
        if (!copilotOpener) throw new Error('Copilot is not available.')
        return copilotOpener(account)
      },
      appVersion: app.getVersion(),
      onAuthFailure: (profileId) => void handleAuthFailure(profileId, getAuthService()),
      usage: getUsageMeter(),
      // Slice 48: read-only links between sessions; the manager is reached lazily, as `titles` does.
      sessionLinks: createSessionLinks({
        grants: makeLinkGrants(getDb()),
        getSummary: (id) => sessionsRepo.get(id),
        manager: () => sessionManager(),
        activity: brainActivity,
        brainChanged: () => brainChanged.notify(),
        // Slice 88b (B4.3): the schedule tools' logic, built on first use.
        scheduleHandlers: () => scheduleRuntime().handlers
      }),
      // Slice 112 (B5.1): the built-in browser; its pages are made on the first tool call, not here.
      browser: browserPort(),
      // Slice 152b (B9): the dozer-help server for project sessions; the guide is read on its first launch.
      help: helpPort(),
      // Slice 152d (D1): the dozer-assistant server of the Assistant chat; built on its first launch.
      assistant: assistantPort(),
      // Slice 210 (B3.4): the operator of a session's folder, whose name and instructions join the system prompt.
      operatorOf: (path) => operatorOfPath(operatorStore().list(), path),
      // Slice 211 (B5.5): the memory of that operator, when it keeps memory.
      operatorMemory: operatorMemoryPort(),
      // Slice 212 (B2.1): the reach of that operator: its own server, spaces, schedules and limits.
      operatorReach: operatorReachPort(),
      // Slice 214a (B2, B4): the same operator on a Codex or Copilot profile.
      operatorProviders: operatorProvidersPort(),
      // Slice 88b (B6.6, P35): a handover moves the schedules its source made.
      schedules: { repointSource: (fromId, toId) => scheduleRuntime().store.repointSource(fromId, toId) },
      // Decision 90: continue a session on another account.
      handover: {
        listProfiles: () => getProfileStore().list(),
        listAccounts: () => getProfileStore().listAccounts(),
        locate: (summary, account) =>
          locateHandoverSource({
            summary,
            sourceAccount: account,
            sourceAccountId: summary.accountId,
            archiveFiles: (id, accountId) => archiveFilesForSession(getDb(), id, accountId)
          }),
        copy: (source, target) => copyHandoverFiles(source, target.configDir, paths.defaultClaudeDir())
      },
      // Slice 29: the earlier conversation of a session loaded from the database, read from its transcript or archive copy.
      loadHistory: (subject, account) =>
        loadSessionHistory({ subject, account, archiveFiles: (id, accountId) => archiveFilesForSession(getDb(), id, accountId) })
    })
    // Slice 49: an account with no live run is asked by a short process that gets no prompt.
    getUsageMeter().setAskWithoutRun((accountId) =>
      askUsageOnce(
        {
          sdk: currentSdk(),
          claudePath: bundledClaudePath(),
          getAccount,
          loginShellPath: getLoginShellPath,
          runFiles: defaultRunFiles(),
          // Slice 76a: a Codex account is asked through a short `codex app-server`; slice 81a: a Copilot account through a short Copilot runtime.
          connectCodex: (account) => {
            if (!codexConnector) throw new Error('Codex is not available.')
            return codexConnector(account)
          },
          openCopilot: (account) => {
            if (!copilotOpener) throw new Error('Copilot is not available.')
            return copilotOpener(account)
          },
          appVersion: app.getVersion()
        },
        accountId
      )
    )
  }
  return manager
}
