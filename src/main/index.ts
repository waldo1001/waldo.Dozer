import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, nativeTheme, shell } from 'electron'
import { closeDb, getDb } from './db'
import { registerAllIpc } from './ipc'
import { appSettings } from './appSettings/instance'
import { applyWindowBackgrounds } from './ipc/settings'
import { themeQuery } from '../shared/customThemes'
import { windowBackground } from '../shared/themes'
import { getAuthService, startAuthService } from './ipc/auth'
import { killLoginsOnQuit } from './auth/quit'
import { createQuitSequence } from './quit/sequence'
import { endShellsOnQuit } from './terminal/quit'
import { runningTerminalService } from './terminal/instance'
import { createCodexAuth } from './codex/auth'
import { bundledCodexPath } from './codex/binary'
import { openCodexConnection, type CodexConnection } from './codex/connection'
import { createCopilotAuth } from './copilot/auth'
import { openCopilotClient, type CopilotAccountClient } from './copilot/connection'
import { bundledCopilotRuntimePath } from './copilot/runtime'
import { cliRunner } from './platform/cli'
import { log } from './platform/log'
import { installReloadKey } from './platform/reloadKey'
import { guardWebContents, mainWindow, setMainWindow } from './platform/mainWindow'
import { getProfileStore } from './profiles/instance'
import { getLoginShellPath, loginShellPathNow } from './profiles/loginShell'
import { archiveRoots } from './archive/copy/roots'
import { startArchiveCopy, type ArchiveCopyHandle } from './archive/copy/service'
import { startOverview } from './overview/runtime'
import { onSessionSummary, useCodexConnector, useCopilotOpener, useSdkClient } from './sessions/singleton'
import { createSessionEndCopier, findTranscript } from './archive/sessionEnd'
import { setArchiveIndex } from './archive/index/instance'
import { createArchiveIndex, type ArchiveIndex } from './archive/index/service'
import { emitEvent } from './ipc/registry'
import { paths } from './platform/paths'
import { browserPages, sweepBrowserStaging } from './browser/instance'
import { startKeepAwake, stopKeepAwake } from './keepAwake/instance'
import { startSeasonalDockIcon } from './seasonal/instance'
import { startRemoteHost, stopRemoteHost } from './remote/hostInstance'
import { startRemoteWatch, stopRemoteWatch } from './remote/watchInstance'
import { currentWindowTitle, startRemoteClient, stopRemoteClient, windowShowsHost } from './remote/clientInstance'
import { recordHelpRun } from './help/instance'
import { startSchedules, stopSchedules } from './schedules/instance'
import { startUpdates, updateService } from './updates/instance'
import { installUpdateOnQuit } from './updates/quit'
import { sweepRunFiles } from './setups/runFiles'
import type { Account } from '../shared/contracts'
import { isTestCopy } from '../shared/testCopy'
import { OLD_VARIABLES_REFUSAL, homeRefusal, loginHomes, oldVariablesRefusal, testOldHomeRefusal } from './platform/homeGuard'
import { copyLayout } from './platform/dataMove'
import { currentLegacy, moveContext, runStartMove } from './platform/startMove'
import { defaultPrivateHomeDeps, ensurePrivateFolders } from './platform/privateHome'

// Slice 190e (rule 4, P14): the old CLAUNES_ variables never open real data. This is the first check of the module body, before the home guard.
const oldVariables = oldVariablesRefusal(process.env)
// Slice 40: a test copy or an agent session without a safe DOZER_HOME must not run on the real data. Neither the single-instance lock
// nor main() runs when it refuses. Slice 190e (rule 5): the same for the old data folder a test copy may name in DOZER_TEST_OLD_HOME.
const refusal = oldVariables !== null ? null : (homeRefusal(process.env, loginHomes()) ?? testOldHomeRefusal(process.env, loginHomes()))

/** `process.kill(pid, 0)`: alive unless there is no such process (EPERM means it exists). Step 1 of the move asks it of the pid in the old app's lock. */
function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function allWindows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows()
}

// A test copy (DOZER_TEST_COPY=1 or the fake SDK) says so in its title and banner: it must never pass for the real app.
const testCopy = isTestCopy(process.env)

function windowsIcon(): { icon?: string } {
  const icon = join(__dirname, '../../resources/icon.png')
  return existsSync(icon) ? { icon } : {}
}

function createWindow(): BrowserWindow {
  const settings = appSettings()
  const window = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 900,
    minHeight: 560,
    // Slice 122 (B3.7): while the window shows a remote host the title says which.
    title: currentWindowTitle(),
    // Slice 37 B9: the first frame already has the theme's colour.
    backgroundColor: windowBackground(settings.theme, nativeTheme.shouldUseDarkColors),
    titleBarStyle: 'hiddenInset',
    // Slice 117a (P6, P7): Windows keeps its native title bar; the menu bar hides (Alt shows it) and a dev run gets the icon.
    ...(process.platform === 'win32' ? { autoHideMenuBar: true, ...windowsIcon() } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  // The page's own <title> would replace the window title once loaded.
  window.on('page-title-updated', (event) => {
    if (testCopy || windowShowsHost()) event.preventDefault()
  })
  // Slice 57b: links never navigate or open app windows (guards shared with the Changes windows); this is "the" main window.
  guardWebContents(window)
  // Slice 157b: on Windows Ctrl+R reaches the page (the Spaces filter) instead of the default menu's Reload.
  installReloadKey(window)
  setMainWindow(window)
  // The preload stays frozen: the page learns the test copy and the theme from its URL.
  // Slice 165 (P24): a test copy may fix the date the holiday decorations use, so a smoke can show any pack.
  const seasonDate = testCopy ? (process.env['DOZER_SEASON_DATE'] ?? '') : ''
  const query: Record<string, string> = { ...(testCopy ? { testCopy: '1' } : {}), ...(/^\d{4}-\d{2}-\d{2}$/.test(seasonDate) ? { seasonDate } : {}), ...themeQuery(settings) }
  if (process.env['ELECTRON_RENDERER_URL']) {
    void window.loadURL(process.env['ELECTRON_RENDERER_URL'] + '?' + new URLSearchParams(query).toString())
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'), { query })
  }
  return window
}

// Decision 84: one instance per data dir. The lock is keyed on Electron's userData path, which `--user-data-dir` changes, so
// a test copy never collides with the real app. A second launch on the same dir must not run ANY of the module body below
// (it would open the database and sweep the first instance's run files, decision 80): it quits at once.
const primary = oldVariables === null && refusal === null && app.requestSingleInstanceLock()

function focusOrCreateWindow(): void {
  const w = mainWindow()
  if (w) {
    if (w.isMinimized()) w.restore()
    w.show()
    w.focus()
  } else {
    createWindow()
  }
}

function main(): void {
  registerAllIpc()
  // Slice 152b (B7): remember the version this run is, and the one before it; a failure is logged and never stops the start.
  recordHelpRun()
  // Slice 50: look for a newer release with the user's gh (only the packaged copy in /Applications, B1).
  startUpdates()
  // Slice 174: an update is staged: the helper swaps it after this process ends and reopens the app.
  if (updateService()?.installAtStart(process.pid)) {
    app.exit(0)
    return
  }
  // Open and migrate the database at startup (slice 01); the rest of the main process reaches it through getDb().
  getDb()
  // Decision 80: files that carried secrets of earlier sessions (settings, MCP configs) are removed at start and at quit.
  sweepRunFiles('start')
  // Slice 112 (decision 1292): downloads an earlier run left in the staging folder are app temp data and go, like the run files.
  try {
    sweepBrowserStaging()
  } catch (error) {
    log('warn', 'browser', 'sweeping the download staging folder failed', { error: String(error) })
  }
  // Slice 106: one will-quit listener ends the Terminal shells and waits for them, then runs the quit steps below once, in order.
  const quit = createQuitSequence({ app, shells: runningTerminalService })
  quit.steps.on('will-quit', () => {
    stopKeepAwake()
    stopSchedules()
    void stopRemoteHost() // slice 122 (B2.9): bye to every client and the socket file goes, before the database closes
    void stopRemoteClient() // slice 122 (B3.11): the ssh child ends (SIGTERM, SIGKILL after 3 s); the stored host stays
    void stopRemoteWatch() // slice 127b (decision 1493): the background connections end the same way
    browserPages().closeAll() // slice 112 (B2.7): the pages and the parking window go before the database closes
    closeDb()
    sweepRunFiles('quit')
  })
  // Slice 50: with an update ready, a quit that really goes ahead starts the detached helper that swaps the bundle.
  installUpdateOnQuit(quit.steps, process.pid, updateService)
  // A running `claude auth login` never outlives the app (auth/quit.ts).
  killLoginsOnQuit(quit.steps, process, getAuthService)
  // Slice 24a, decision 94: the shells of the Terminal tab are children of the app; `app.exit()` ends them (will-quit: the sequence above).
  endShellsOnQuit(process, runningTerminalService)

  // Decisions 62 and 65: open the store (this migrates a version 1 profiles.json once, decision 66). ~/.claude is only a
  // read-only source now: there is no default profile to adopt and no link to repair.
  try {
    getProfileStore()
  } catch (error) {
    log('error', 'profiles', 'startup failed', { error: error instanceof Error ? error.message : String(error) })
  }

  let archiveCopy: ArchiveCopyHandle | undefined
  let archiveIndex: ArchiveIndex | undefined

  void app.whenReady().then(async () => {
    // Slice 08: sessions run on the scripted dev fake (no process, no login) only when this is set; otherwise it is never loaded.
    if (process.env['DOZER_FAKE_SDK'] === '1') {
      const { createDevFakeSdk } = await import('./sessions/devFakeSdk')
      useSdkClient(createDevFakeSdk())
      log('warn', 'sessions', 'DOZER_FAKE_SDK=1: sessions use the dev fake SDK, no Claude Code process is started')
    }
    void getLoginShellPath()
    nativeTheme.on('updated', applyWindowBackgrounds)
    // Smoke tests only: DOZER_FAKE_LOGIN=1 swaps `claude auth login` for a local script, the real login is never started.
    let cli = cliRunner
    if (process.env['DOZER_FAKE_LOGIN'] === '1') {
      const { createFakeLoginCli } = await import('./auth/devFakeLogin')
      cli = createFakeLoginCli(cliRunner)
      log('warn', 'auth', 'DOZER_FAKE_LOGIN=1: auth login runs a local fake script, no browser and no real login')
    }
    // Slice 66, B6: the Codex login of Codex accounts. `DOZER_FAKE_CODEX=1` swaps it for a built-in fake: no Codex process, no browser, no port 1455. The fake keeps thread history under <DOZER_HOME>/fake-codex, never in a Codex home.
    let connectCodex: (account: Account) => CodexConnection = (account) =>
      openCodexConnection({ account, binary: bundledCodexPath(), baseEnv: process.env, loginShellPath: loginShellPathNow() })
    let openCodexUrl: (url: string) => void | Promise<void> = (url) => shell.openExternal(url)
    if (process.env['DOZER_FAKE_CODEX'] === '1') {
      const { createDevFakeCodex } = await import('./codex/devFakeCodex')
      connectCodex = createDevFakeCodex().connect
      openCodexUrl = () => undefined
      log('warn', 'auth', 'DOZER_FAKE_CODEX=1: Codex login and checks use a built-in fake, no Codex process, no browser and no port')
    }
    // Slice 70, B6: the Copilot login of Copilot accounts. `DOZER_FAKE_COPILOT=1` swaps it for a built-in fake: no runtime, no browser, no port.
    let openCopilot: (account: Account) => CopilotAccountClient = (account) =>
      openCopilotClient({ account, runtimePath: bundledCopilotRuntimePath(), baseEnv: process.env, loginShellPath: loginShellPathNow(), version: app.getVersion() })
    let openCopilotUrl: (url: string) => void | Promise<void> = (url) => shell.openExternal(url)
    if (process.env['DOZER_FAKE_COPILOT'] === '1') {
      const { createDevFakeCopilot } = await import('./copilot/devFakeCopilot')
      openCopilot = createDevFakeCopilot().open
      openCopilotUrl = () => undefined
      log('warn', 'auth', 'DOZER_FAKE_COPILOT=1: Copilot login and checks use a built-in fake, no runtime, no browser and no port')
    }
    useCodexConnector(connectCodex) // slice 68: Codex sessions start their app-server the same way (real or fake)
    useCopilotOpener(openCopilot) // slice 74a: Copilot sessions open their runtime client the same way (real or fake)
    startAuthService({
      cli,
      codex: createCodexAuth({ connect: connectCodex, openUrl: openCodexUrl, version: app.getVersion() }),
      copilot: createCopilotAuth({ open: openCopilot, openUrl: openCopilotUrl, env: process.env }),
      accounts: () => getProfileStore().listAccounts(),
      accountOfProfile: (profileId) => getProfileStore().get(profileId)?.accountId,
      persist: (accountId, fields) => {
        try {
          getProfileStore().updateAccount(accountId, fields)
        } catch (error) {
          log('warn', 'profiles', 'could not store auth state', { accountId, error: error instanceof Error ? error.message : String(error) })
        }
      },
      loginShellPath: loginShellPathNow
    })
    startOverview({ openWindow: createWindow })
    // Slice 88b (B8.1): the scheduler ticks from here on; nothing starts in its first 2 minutes (P31).
    startSchedules()
    // Slice 122 (B2.2): serves other Macs when Remote access is on (a test copy only with DOZER_REMOTE_HOST=1).
    startRemoteHost()
    // Slice 122 (B3): the client side, before the first window: the forwarder and the gate are set before any call arrives.
    startRemoteClient()
    // Slice 127b (decision 1493): one background connection per host, for the Remote section and its notices.
    startRemoteWatch()
    // Slice 24a: a Done session ends its shell (B6.2). Shells only exist once the service was created by the first attach or Run
    // (which also writes the init files, B4.1), so a summary before that has nothing to end.
    onSessionSummary((summary) => runningTerminalService()?.onSummary(summary))
    // Slice 46: the hold is wired before the first window, so no session can run before it.
    startKeepAwake()
    // Slice 165c (B12): the seasonal Dock icon, Mac only; a test copy may fix the date with DOZER_SEASON_DATE.
    startSeasonalDockIcon()
    createWindow()
    // Decision 29: a finished turn or session copies its transcript at once; the import pauses while a session streams.
    const sessionEnd = createSessionEndCopier({
      transcriptPath: (summary) => {
        // The transcript lives in the config dir of the account the session ran under (decision 62).
        const store = getProfileStore()
        const account = store.getAccount(summary.accountId ?? store.get(summary.profileId)?.accountId ?? '')
        return account ? findTranscript(account.configDir, summary.projectPath, summary.id) : undefined
      },
      copyNow: async (sourcePath) => {
        await archiveCopy?.copyNow(sourcePath)
      }
    })
    onSessionSummary(sessionEnd.observe)
    // Slice 09, decisions 62 and 65: roots come from an injected function (every live account, ~/.claude only without
    // DOZER_HOME, plus the smoke fixture root). Slice 10: every copy is mirrored into the database and indexed in small slices.
    archiveIndex = createArchiveIndex({
      db: getDb,
      archiveRoot: paths.archive(),
      emit: (progress) => emitEvent(allWindows, 'archive:progress', progress),
      // A transcript in an account's config dir is attributed to that account exactly (decision 62).
      accountIds: () => getProfileStore().allAccountIds(),
      // Slice 190e (P1): a transcript that names a folder under ~/.claunes is stored as the same folder under ~/.dozer while the old path is the link.
      index: { legacy: currentLegacy() }
    })
    setArchiveIndex(archiveIndex)
    startArchiveCopy({
      roots: () => archiveRoots(process.env, () => getProfileStore().listAccounts(), getProfileStore().sourceDir()),
      idle: sessionEnd.idle,
      onCopied: archiveIndex.onCopied,
      onProgress: archiveIndex.onImportProgress,
      onPass: archiveIndex.onPass
    }).then(
      (handle) => (archiveCopy = handle),
      (error) => log('error', 'archive', 'archive copy did not start', { error: String(error) })
    )
    app.on('activate', () => {
      if (mainWindow() === undefined) createWindow()
    })
  })

  // Decision 29: a crash loses seconds at most; on quit the pending copies are flushed.
  app.on('before-quit', () => {
    void archiveCopy?.flush()
    void archiveIndex?.stop() // the index resumes from its saved offsets at the next start
  })

  // Decision 22: closing the window keeps the app running. Quit goes through the app menu; the quit guard (slice 08, overview/quitGuard.ts) asks first while sessions work.
  app.on('window-all-closed', () => undefined)
  app.on('second-instance', () => { if (mainWindow() === undefined && updateService()?.installOnRelaunch()) { app.quit(); return } focusOrCreateWindow() })
}

if (refusal !== null) {
  process.stderr.write(`Refused: a test copy or agent session needs a scratch DOZER_HOME (${refusal}). Nothing was started.\n`)
  app.exit(78)
} else if (oldVariables !== null) {
  process.stderr.write(`${OLD_VARIABLES_REFUSAL}\n`)
  app.exit(78)
} else if (primary) {
  // Slice 190e (rule 5, P1): the data of Claunes Agents moves to ~/.dozer here: after the single-instance lock, before the private folders, the log
  // and the database. An unexpected error counts as a refusal. With DOZER_HOME set nothing moves, except in a test copy with DOZER_TEST_OLD_HOME.
  const context = moveContext(process.env, { home: homedir(), appData: app.getPath('appData') })
  const move = context === null ? null : runStartMove(context, { platform: process.platform, isAlive: processIsAlive, now: () => new Date() })
  if (move !== null && move.kind === 'refused') {
    // The text goes to stderr first: the error box is modal, and a script that started this copy reads the reason from stderr.
    process.stderr.write(`${move.text}\n`)
    dialog.showErrorBox('Dozer did not start', move.text)
    app.exit(78)
  } else {
    // P7: the window layout (Local Storage) comes along from the old app data folder, before Electron is ready; no cookies, the old folder stays (P17).
    if (context !== null) copyLayout(context.oldAppData, app.getPath('userData'))
    // Slice 114a (decisions 1317-1327): on Windows the two data folders are made private first; no-op elsewhere.
    const notPrivate = ensurePrivateFolders([paths.home(process.env), app.getPath('userData')], defaultPrivateHomeDeps())
    if (notPrivate === null) {
      main()
    } else {
      log('error', 'app', 'a data folder is not private', { folder: notPrivate.folder, reason: notPrivate.reason })
      const text = `Dozer could not make ${notPrivate.folder} private: ${notPrivate.reason}. Nothing was started.`
      dialog.showErrorBox('Dozer could not start', text)
      process.stderr.write(`${text}\n`)
      app.exit(78)
    }
  }
} else {
  log('info', 'app', 'another copy runs on this data dir; quitting')
  app.quit()
}
