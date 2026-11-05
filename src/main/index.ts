import { join } from 'node:path'
import { app, BrowserWindow, shell } from 'electron'
import { decideNavigation, decideWindowOpen } from '../shared/externalUrl'
import { closeDb, getDb } from './db'
import { registerAllIpc } from './ipc'
import { startAuthService } from './ipc/auth'
import { log } from './platform/log'
import { prepareAllConfigDirs } from './profiles/configDir'
import { getProfileStore } from './profiles/instance'
import { getLoginShellPath, loginShellPathNow } from './profiles/loginShell'
import { archiveRoots } from './archive/copy/roots'
import { startArchiveCopy, type ArchiveCopyHandle } from './archive/copy/service'
import { startOverview } from './overview/runtime'
import { onSessionSummary, useSdkClient } from './sessions/singleton'
import { createSessionEndCopier, findTranscript } from './archive/sessionEnd'
import { setArchiveIndex } from './archive/index/instance'
import { createArchiveIndex, type ArchiveIndex } from './archive/index/service'
import { emitEvent } from './ipc/registry'
import { paths } from './platform/paths'

export function allWindows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows()
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 900,
    minHeight: 560,
    title: 'Claunes Agents',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  // Links never navigate or open app windows: only http(s) leaves, through the system browser (src/shared/externalUrl.ts).
  window.webContents.setWindowOpenHandler(({ url }) => {
    const { openExternal } = decideWindowOpen(url)
    if (openExternal) void shell.openExternal(openExternal)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    const decision = decideNavigation(url, window.webContents.getURL())
    if (decision.allow) return
    event.preventDefault()
    if (decision.openExternal) void shell.openExternal(decision.openExternal)
  })
  if (process.env['ELECTRON_RENDERER_URL']) {
    void window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return window
}

registerAllIpc()
// Open and migrate the database at startup (slice 01); the rest of the main process reaches it through getDb().
getDb()
app.on('will-quit', () => closeDb())

// Slice 02: adopt ~/.claude as the default profile (decision 10) and self-heal every profile's links.
try {
  const profileStore = getProfileStore()
  profileStore.ensureDefault()
  prepareAllConfigDirs(profileStore)
} catch (error) {
  log('error', 'profiles', 'startup failed', { error: error instanceof Error ? error.message : String(error) })
}

let archiveCopy: ArchiveCopyHandle | undefined
let archiveIndex: ArchiveIndex | undefined

void app.whenReady().then(async () => {
  // Slice 08: sessions run on the scripted dev fake (no process, no login) only when this is set; otherwise it is never loaded.
  if (process.env['CLAUNES_FAKE_SDK'] === '1') {
    const { createDevFakeSdk } = await import('./sessions/devFakeSdk')
    useSdkClient(createDevFakeSdk())
    log('warn', 'sessions', 'CLAUNES_FAKE_SDK=1: sessions use the dev fake SDK, no Claude Code process is started')
  }
  void getLoginShellPath()
  startAuthService({
    profiles: () => getProfileStore().list(),
    persist: (profileId, fields) => {
      try {
        getProfileStore().update(profileId, fields)
      } catch (error) {
        log('warn', 'profiles', 'could not store auth state', { profileId, error: error instanceof Error ? error.message : String(error) })
      }
    },
    loginShellPath: loginShellPathNow
  })
  startOverview({ openWindow: createWindow })
  createWindow()
  // Decision 29: a finished turn or session copies its transcript at once; the import pauses while a session streams.
  const sessionEnd = createSessionEndCopier({
    transcriptPath: (summary) => {
      const profile = getProfileStore().get(summary.profileId)
      return profile ? findTranscript(profile.configDir, summary.projectPath, summary.id) : undefined
    },
    copyNow: async (sourcePath) => {
      await archiveCopy?.copyNow(sourcePath)
    }
  })
  onSessionSummary(sessionEnd.observe)
  // Slice 09: roots come from an injected function (the profile store, the default profile only without CLAUNES_HOME,
  // plus the smoke fixture root). Slice 10: every copy is mirrored into the database and indexed in small slices.
  archiveIndex = createArchiveIndex({
    db: getDb,
    archiveRoot: paths.archive(),
    emit: (progress) => emitEvent(allWindows, 'archive:progress', progress)
  })
  setArchiveIndex(archiveIndex)
  startArchiveCopy({
    roots: () => archiveRoots(process.env, () => getProfileStore().list()),
    idle: sessionEnd.idle,
    onCopied: archiveIndex.onCopied,
    onProgress: archiveIndex.onImportProgress,
    onPass: archiveIndex.onPass
  }).then(
    (handle) => (archiveCopy = handle),
    (error) => log('error', 'archive', 'archive copy did not start', { error: String(error) })
  )
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Decision 29: a crash loses seconds at most; on quit the pending copies are flushed.
app.on('before-quit', () => {
  void archiveCopy?.flush()
  void archiveIndex?.stop() // the index resumes from its saved offsets at the next start
})

// Decision 22: closing the window keeps the app running. Quit goes through the app menu; the quit guard (slice 08, overview/quitGuard.ts) asks first while sessions work.
app.on('window-all-closed', () => undefined)
