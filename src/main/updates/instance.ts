import { execFile } from 'node:child_process'
import { mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, win32 } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { appSettings } from '../appSettings/instance'
import { emitEvent } from '../ipc/registry'
import { log } from '../platform/log'
import { paths } from '../platform/paths'
import { getLoginShellPath, loginShellPathNow } from '../profiles/loginShell'
import { runGh, updateGhEnv } from './gh'
import { copyFolder } from './copyFolder'
import { recycleInUpdatesCommand } from './helperWindows'
import { UpdateService, ditto } from './service'
import { readBundleId, removeOwnStage, verifyRelease } from './verify'
import { verifyWindowsRelease } from './verifyWindows'
import { APP_TARGET, SEAM_VARIABLES, UPDATE_TEAM, updateSeams, updatesAllowed } from './version'
import { windowsUpdateRefusal } from './windowsAppFolder'

let instance: UpdateService | undefined

/** Undefined before `startUpdates`. */
export function updateService(): UpdateService | undefined {
  return instance
}

/** For tests. */
export function setUpdateService(service: UpdateService | undefined): void {
  instance = service
}

/** No-op before `startUpdates`. */
export function setUpdateAuto(on: boolean): void {
  instance?.setAuto(on)
}

/** The Trash through Finder, only for something inside `<home>/updates/` (the helper does the same for the old bundle). */
function trashInUpdates(updatesDir: string, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!path.startsWith(`${updatesDir}/`) || /["\\]/.test(path)) return reject(new Error('refusing to trash a path outside the updates folder'))
    execFile('osascript', ['-e', `tell application "Finder" to delete POSIX file "${path}"`], (error) => (error ? reject(error) : resolve()))
  })
}

/** Slice 118 B12: the Recycle Bin, only for something inside `<home>\updates\` (the same guard, `recycleInUpdatesCommand`). */
function recycleInUpdates(updatesDir: string, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let command: { file: string; args: string[] }
    try {
      command = recycleInUpdatesCommand(updatesDir, path, process.env['SystemRoot'] || 'C:\\Windows')
    } catch (error) {
      return reject(error)
    }
    execFile(command.file, command.args, { windowsHide: true, timeout: 120_000 }, (error) => (error ? reject(error) : resolve()))
  })
}

/** Slice 50. Creates the service and starts it; calling it twice is a no-op. */
export function startUpdates(): void {
  if (instance) return
  const env = process.env
  const exe = app.getPath('exe')
  log('info', 'updates', 'app.isPackaged', { isPackaged: app.isPackaged })
  log('info', 'updates', "app.getPath('exe')", { exe })
  const seams = updateSeams(env, homedir(), process.platform)
  if (seams.target === undefined) {
    for (const name of SEAM_VARIABLES) if (env[name] !== undefined) log('warn', 'updates', 'an update test switch is set and ignored', { name })
  }
  let refusal: ReturnType<typeof windowsUpdateRefusal> = null
  if (process.platform === 'win32') {
    let entries: string[] | null = null
    try {
      entries = readdirSync(win32.dirname(exe))
    } catch {
      entries = null
    }
    refusal = windowsUpdateRefusal({ isPackaged: app.isPackaged, exePath: exe, env, arch: process.arch, entries })
    if (refusal) log('info', 'updates', 'windows refusal', { reason: refusal.reason, detail: refusal.detail })
  }
  const allowed = process.platform === 'win32' ? refusal === null : seams.target !== undefined || updatesAllowed({ isPackaged: app.isPackaged, exePath: exe, env, platform: process.platform })
  const home = paths.home()
  const updatesDir = join(home, 'updates')
  const gh = seams.gh ?? 'gh'
  instance = new UpdateService({
    home,
    current: seams.version ?? app.getVersion(),
    allowed,
    arch: process.arch,
    platform: process.platform,
    target: seams.target ?? (process.platform === 'win32' ? win32.dirname(exe) : APP_TARGET),
    ...(refusal ? { refusal } : {}),
    seams,
    autoUpdate: () => appSettings().autoUpdate,
    loginPath: () => getLoginShellPath(),
    gh: (args, timeoutMs) => {
      mkdirSync(updatesDir, { recursive: true })
      return runGh(args, { gh, env: updateGhEnv(process.platform === 'win32' ? undefined : loginShellPathNow(), env, process.platform), timeoutMs, cwd: updatesDir, platform: process.platform })
    },
    verify: (dir, version) =>
      process.platform === 'win32'
        ? verifyWindowsRelease(dir, version)
        : verifyRelease(dir, version, { team: seams.team ?? UPDATE_TEAM, skipGatekeeper: seams.skipGatekeeper, arch: process.arch, platform: process.platform }),
    trash: (path) => (process.platform === 'win32' ? recycleInUpdates(updatesDir, path) : trashInUpdates(updatesDir, path)),
    // Slice 252 (decisions 2748, 2751): Mac only, Windows keeps the Recycle Bin.
    ...(process.platform === 'darwin' ? { removeStage: (path: string) => removeOwnStage(updatesDir, path, seams.team ?? UPDATE_TEAM) } : {}),
    copyApp: process.platform === 'win32' ? copyFolder : ditto,
    bundleId: readBundleId,
    emit: (status) => emitEvent(() => BrowserWindow.getAllWindows(), 'updates:status', status),
    now: () => new Date(),
    setTimer: (fn, ms) => {
      const timer = setTimeout(fn, ms)
      timer.unref()
      return { clear: () => clearTimeout(timer) }
    }
  })
  instance.start()
}
