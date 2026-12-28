import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { UpdateStatus } from '../../shared/contracts'
import { log } from '../platform/log'
import { GH_DOWNLOAD_MS, GH_LOOKUP_MS, type GhResult } from './gh'
import { namesFor } from './appNames'
import { releaseZipName } from './asset'
import { spawnHelper } from './helper'
import { spawnWindowsHelper } from './helperWindows'
import { UPDATE_REPO, isNewer, tagVersion, type UpdateSeams } from './version'
import type { verifyRelease } from './verify'
import { WINDOWS_APP_ENTRIES, type WindowsUpdateRefusal } from './windowsAppFolder'

export const FIRST_CHECK_MS = 60_000
export const CHECK_EVERY_MS = 21_600_000

export interface UpdateDeps {
  home: string
  current: string
  allowed: boolean
  /** `process.arch` in the app (B6); picks the release zip. */
  arch: string
  /** `process.platform` in the app (slice 118 B5); picks the release zip. */
  platform: NodeJS.Platform
  target: string
  seams: UpdateSeams
  /** Slice 130 B4: why a Windows copy may not update; carried into `unsupported`. */
  refusal?: WindowsUpdateRefusal
  autoUpdate(): boolean
  loginPath(): Promise<string | undefined>
  gh(args: string[], timeoutMs: number): Promise<GhResult>
  verify(dir: string, version: string): ReturnType<typeof verifyRelease>
  trash(path: string): Promise<void>
  /** Slice 252: Mac only; without it, or when it returns false, the stage goes to the Trash. */
  removeStage?(path: string): Promise<boolean>
  /** Slice 118 B11: copies the verified app folder to the stage. Mac: `ditto` (the exported `ditto`); Windows: a recursive `fs.cp`. */
  copyApp(from: string, to: string): Promise<void>
  /** Slice 190b: `CFBundleIdentifier` of an app bundle, undefined when it cannot be read (Mac only; `readBundleId` of verify.ts). */
  bundleId?(app: string): Promise<string | undefined>
  emit(status: UpdateStatus): void
  now(): Date
  setTimer(fn: () => void, ms: number): { clear(): void }
}

interface State {
  skipped?: string
  check?: string
  autoTried?: string
}

const VERSION_DIR = /^\d+\.\d+\.\d+$/
/** Slice 190b (P8): the text of the status when a Dozer.app that is not ours stands where the bridge would install ours. */
export const FOREIGN_DOZER = 'Another app named Dozer is in /Applications. Move or remove it, then press Check now.'
const DOWNLOAD_DIR = /^\.download-[a-z0-9]{6}$/

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function ditto(from: string, to: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('ditto', [from, to], (error) => (error ? reject(error) : resolve()))
  })
}

/**
 * Slice 50 (decisions 406-421). Looks for a newer release with the user's `gh`, downloads and verifies it, stages it under
 * `<home>/updates/<X>/` and, at a real quit, starts the detached helper that swaps the bundle.
 */
export class UpdateService {
  private current: UpdateStatus
  private inFlight: Promise<void> | undefined
  private reopen = false
  private timer: { clear(): void } | undefined
  /** The version staged in `ready`; kept apart from `current` because a check does not change a ready status. */
  private staged: string | undefined

  constructor(private readonly deps: UpdateDeps) {
    this.current = this.usable ? { kind: 'idle', current: deps.current, checkedAt: null } : { kind: 'unsupported', ...(deps.refusal ?? {}) }
  }

  /** B5: allowed, and this arch has a release zip. */
  private get usable(): boolean {
    return this.deps.allowed && releaseZipName(this.deps.current, this.deps.arch, this.deps.platform) !== undefined
  }

  private get updatesDir(): string {
    return join(this.deps.home, 'updates')
  }

  private set(status: UpdateStatus): void {
    this.current = status
    this.deps.emit(status)
  }

  status(): UpdateStatus {
    return this.current
  }

  /** B3, B13. A copy that may not update stays `unsupported`: no timer and no `gh` ever. */
  start(): void {
    if (!this.usable) {
      this.current = { kind: 'unsupported', ...(this.deps.refusal ?? {}) }
      return
    }
    this.removeLeftoverDownloads()
    const result = this.readLastResult()
    if (result && result.outcome === 'unverified') {
      this.writeState({ skipped: result.version, check: result.step })
      this.current = { kind: 'unverified', current: this.deps.current, version: result.version, check: result.step }
    } else if (result && result.outcome === 'failed') {
      // Slice 193 B5: no state is written (no skip); the next check retries and replaces this status.
      this.current = { kind: 'install-failed', current: this.deps.current, version: result.version, step: result.step }
    } else if (!this.deps.autoUpdate()) {
      this.current = { kind: 'off', current: this.deps.current }
    }
    // Slice 174 B2: a complete staged folder from an earlier run is ready again, so it is not downloaded twice.
    if (this.current.kind === 'idle') {
      const v = this.stagedOnDisk()
      if (v) {
        this.staged = v
        this.current = { kind: 'ready', current: this.deps.current, version: v }
      }
    }
    if (this.deps.autoUpdate()) this.schedule(this.deps.seams.firstMs ?? FIRST_CHECK_MS)
  }

  /** Slice 174 B2: Windows only. The newest <X> folder that is newer than this copy, has staged.ok and the exe. */
  private stagedOnDisk(): string | undefined {
    if (this.deps.platform !== 'win32') return undefined
    let names: string[]
    try {
      names = readdirSync(this.updatesDir)
    } catch {
      return undefined
    }
    let best: string | undefined
    for (const name of names) {
      if (!VERSION_DIR.test(name) || !isNewer(name, this.deps.current)) continue
      if (!existsSync(join(this.updatesDir, name, 'staged.ok'))) continue
      const app = namesFor(name).app
      if (!existsSync(join(this.updatesDir, name, app, `${app}.exe`))) continue
      if (best === undefined || isNewer(name, best)) best = name
    }
    return best
  }

  /** Slice 174 B3 and B4 share this guard: Windows, usable, auto update on, ready, and this version not yet tried at start. */
  private autoInstallable(logTried = false): string | undefined {
    if (this.deps.platform !== 'win32' || !this.usable || !this.deps.autoUpdate() || this.current.kind !== 'ready') return undefined
    const version = this.current.version
    if (this.readState().autoTried === version) {
      if (logTried) log('info', 'updates', 'staged update already tried at start', { version })
      return undefined
    }
    return version
  }

  /** Slice 174 B3: at app start, one automatic try per version; true when the helper was started (the caller then exits). */
  installAtStart(pid: number): boolean {
    const version = this.autoInstallable(true)
    if (version === undefined) return false
    if (!this.writeState({ ...this.readState(), autoTried: version })) return false
    this.reopen = true
    log('info', 'updates', 'installing the staged update at start', { version })
    const started = this.startWindowsHelper(pid, version)
    if (!started) this.reopen = false
    return started
  }

  /** Slice 174 B4: a relaunch with no window; true means the caller quits and will-quit starts the helper. */
  installOnRelaunch(): boolean {
    if (this.autoInstallable() === undefined) return false
    this.reopen = true
    return true
  }

  private schedule(ms: number): void {
    this.timer?.clear()
    this.timer = this.deps.setTimer(() => {
      this.schedule(CHECK_EVERY_MS)
      void this.check(false)
    }, ms)
  }

  setAuto(on: boolean): void {
    if (!this.usable) return
    if (on && this.timer) return
    this.timer?.clear()
    this.timer = undefined
    if (on) {
      if (this.current.kind === 'off') this.set({ kind: 'idle', current: this.deps.current, checkedAt: null })
      this.schedule(this.deps.seams.firstMs ?? FIRST_CHECK_MS)
    } else if (this.current.kind === 'idle' && this.current.checkedAt === null) {
      this.set({ kind: 'off', current: this.deps.current })
    }
  }

  /** B3-B10. Resolves when the check (and any download) ends. A second call while one runs returns at once. Never rejects. */
  check(manual: boolean): Promise<void> {
    if (!this.usable) return Promise.resolve()
    this.inFlight ??= this.guarded(manual).finally(() => (this.inFlight = undefined))
    return this.inFlight
  }

  private async guarded(manual: boolean): Promise<void> {
    try {
      await this.run(manual)
    } catch (error) {
      log('warn', 'updates', 'check failed')
      this.report({ kind: 'failed', current: this.deps.current, reason: message(error).slice(0, 200), checkedAt: this.deps.now().toISOString() })
    }
  }

  /** A `ready` status stays unless a newer version makes it `ready` again (B10). */
  private report(status: UpdateStatus): void {
    if (this.current.kind === 'ready') return
    this.set(status)
  }

  private async run(manual: boolean): Promise<void> {
    const { current } = this.deps
    if (this.current.kind !== 'ready') this.set({ kind: 'checking', current })
    await this.deps.loginPath()
    const lookup = await this.deps.gh(['api', `repos/${UPDATE_REPO}/releases/latest`, '--jq', '.tag_name'], GH_LOOKUP_MS)
    const checkedAt = this.deps.now().toISOString()
    if (lookup.kind === 'missing') return this.report({ kind: 'no-gh', current })
    if (lookup.kind === 'failed') {
      log('info', 'updates', 'lookup failed', { exitCode: lookup.exitCode })
      return this.report({ kind: 'failed', current, reason: lookup.reason, checkedAt })
    }
    const tag = lookup.stdout.trim()
    log('info', 'updates', 'latest release', { tag })
    const version = tagVersion(tag)
    if (!version || !isNewer(version, current)) return this.report({ kind: 'idle', current, checkedAt })
    if (this.staged && !isNewer(version, this.staged)) return

    const state = this.readState()
    if (manual) {
      if (state.skipped) this.writeState({})
    } else if (state.skipped) {
      if (isNewer(version, state.skipped)) this.writeState({})
      else if (version === state.skipped) return this.report({ kind: 'idle', current, checkedAt })
    }
    if (await this.foreignDozerAt(version)) return this.report({ kind: 'failed', current, reason: FOREIGN_DOZER, checkedAt })
    await this.download(version)
  }

  /**
   * Slice 190b (P8), Mac only: a Dozer release is installed as `Dozer.app` in the folder of the running copy. When that file is
   * there and its bundle id is not ours, it belongs to another app: nothing is downloaded. Unreadable counts as foreign.
   */
  private async foreignDozerAt(version: string): Promise<boolean> {
    if (this.deps.platform !== 'darwin' || namesFor(version).app !== 'Dozer' || !this.deps.bundleId) return false
    const dozer = join(dirname(this.deps.target), 'Dozer.app')
    if (!existsSync(dozer)) return false
    return (await this.deps.bundleId(dozer)) !== namesFor(version).bundleId
  }

  private async download(version: string): Promise<void> {
    const { current } = this.deps
    mkdirSync(this.updatesDir, { recursive: true })
    const dir = join(this.updatesDir, `.download-${randomBytes(3).toString('hex')}`)
    mkdirSync(dir)
    if (this.current.kind !== 'ready') this.set({ kind: 'downloading', current, version })
    const zip = releaseZipName(version, this.deps.arch, this.deps.platform)!
    const got = await this.deps.gh(['release', 'download', `v${version}`, '-R', UPDATE_REPO, '-p', zip, '-p', `${zip}.sha256`, '-D', dir], GH_DOWNLOAD_MS)
    if (got.kind !== 'ok') {
      log('info', 'updates', 'download failed', { exitCode: got.kind === 'failed' ? got.exitCode : undefined })
      this.removeDownload(dir)
      return this.report(got.kind === 'missing' ? { kind: 'no-gh', current } : { kind: 'failed', current, reason: got.reason, checkedAt: this.deps.now().toISOString() })
    }
    const verified = await this.deps.verify(dir, version)
    if (!verified.ok) {
      log('warn', 'updates', 'the download did not verify', { version, check: verified.check })
      await this.deps.trash(dir).catch((error) => log('warn', 'updates', 'could not trash the download', { error: message(error) }))
      this.writeState({ skipped: version, check: verified.check })
      return this.report({ kind: 'unverified', current, version, check: verified.check })
    }
    try {
      await this.stage(version, verified.app)
    } catch (error) {
      // The earlier stage, if any, is already gone (deleted or in the Trash): nothing is ready any more.
      this.removeDownload(dir)
      this.staged = undefined
      this.current = { kind: 'idle', current, checkedAt: null }
      return this.report({ kind: 'failed', current, reason: message(error).slice(0, 200), checkedAt: this.deps.now().toISOString() })
    }
    this.removeDownload(dir)
    this.staged = version
    this.set({ kind: 'ready', current, version })
    log('info', 'updates', 'update ready', { version })
  }

  /** B10: the bundle goes to `<home>/updates/<X>/Claunes Agents.app` (Windows, slice 118 B11: the folder `Claunes Agents`; slice 190b: `Dozer.app` and `Dozer` from 1.0.0); any other staged version is deleted when provably ours (Mac, slice 252), else it goes to the Trash. */
  private async stage(version: string, app: string): Promise<void> {
    for (const name of readdirSync(this.updatesDir)) {
      if (!VERSION_DIR.test(name)) continue
      const old = join(this.updatesDir, name)
      if (await this.deps.removeStage?.(old)) log('info', 'updates', 'old stage deleted', { version: name })
      else await this.deps.trash(old)
    }
    const folder = join(this.updatesDir, version)
    mkdirSync(folder)
    const name = namesFor(version).app
    await this.deps.copyApp(app, join(folder, this.deps.platform === 'win32' ? name : `${name}.app`))
    // Slice 174 B1: the copy is complete; start() trusts only a folder with this marker.
    writeFileSync(join(folder, 'staged.ok'), `${version}\n`)
  }

  /** P13: our own `.download-xxxxxx` folder, guarded by name, is hard-deleted (decisions 87, 420, 1642); so is a proven stage (`removeStage`, 2748). */
  private removeDownload(dir: string): void {
    const name = basename(dir)
    if (!DOWNLOAD_DIR.test(name) || dir !== join(this.updatesDir, name)) return
    // A failed cleanup must not replace the real outcome (it hid the stage error behind an EPERM on Windows).
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch (error) {
      log('warn', 'updates', 'could not remove the download folder', { error: message(error) })
    }
  }

  /** Decision 1642: at start no download runs, so every `.download-xxxxxx` in `updates/` is a leftover of a failed or killed run. */
  private removeLeftoverDownloads(): void {
    let names: string[]
    try {
      names = readdirSync(this.updatesDir)
    } catch {
      return
    }
    for (const name of names) if (DOWNLOAD_DIR.test(name)) this.removeDownload(join(this.updatesDir, name))
  }

  /** B14. Throws `No update is ready.` unless `ready`. */
  requestRestart(): void {
    if (this.current.kind !== 'ready') throw new Error('No update is ready.')
    this.reopen = true
  }

  clearReopen(): void {
    this.reopen = false
  }

  /** B11: at a real quit with an update ready, the detached helper swaps the bundle once this process has exited. */
  onWillQuit(pid: number): void {
    if (this.current.kind !== 'ready') return
    if (this.deps.platform === 'win32') {
      this.startWindowsHelper(pid, this.current.version)
      return
    }
    const { seams } = this.deps
    const env: Record<string, string> = { PATH: process.env['PATH'] ?? '/usr/bin:/bin:/usr/sbin:/sbin' }
    if (process.env['HOME']) env['HOME'] = process.env['HOME']
    if (process.env['USER']) env['USER'] = process.env['USER']
    if (seams.team) env['DOZER_UPDATE_TEAM'] = seams.team
    if (seams.skipGatekeeper) env['DOZER_UPDATE_SKIP_GATEKEEPER'] = '1'
    if (seams.noOpen) env['DOZER_UPDATE_NO_OPEN'] = '1'
    // Slice 190b: Dozer 1.0.0 is installed as `Dozer.app` beside the running bundle (CURRENT), which goes to the Trash afterwards.
    const names = namesFor(this.current.version)
    const target = names.app === 'Dozer' ? join(dirname(this.deps.target), 'Dozer.app') : this.deps.target
    try {
      spawnHelper({
        home: this.deps.home,
        pid,
        staged: join(this.updatesDir, this.current.version, `${names.app}.app`),
        target,
        current: this.deps.target,
        version: this.current.version,
        reopen: this.reopen,
        env
      })
    } catch (error) {
      log('error', 'updates', 'could not start the update helper', { error: message(error) })
    }
  }

  /** Slice 118 B10: the PowerShell helper; it gets its own small environment inside `spawnWindowsHelper`. */
  private startWindowsHelper(pid: number, version: string): boolean {
    try {
      spawnWindowsHelper({
        home: this.deps.home,
        pid,
        app: namesFor(version).app,
        staged: join(this.updatesDir, version, namesFor(version).app),
        target: this.deps.target,
        version,
        reopen: this.reopen,
        appEntries: [...WINDOWS_APP_ENTRIES],
        env: process.env
      })
      return true
    } catch (error) {
      log('error', 'updates', 'could not start the update helper', { error: message(error) })
      return false
    }
  }

  private statePath(): string {
    return join(this.updatesDir, 'state.json')
  }

  private readState(): State {
    try {
      const raw: unknown = JSON.parse(readFileSync(this.statePath(), 'utf8'))
      if (typeof raw !== 'object' || raw === null) return {}
      const r = raw as Record<string, unknown>
      return { ...(typeof r['skipped'] === 'string' ? { skipped: r['skipped'] } : {}), ...(typeof r['check'] === 'string' ? { check: r['check'] } : {}), ...(typeof r['autoTried'] === 'string' ? { autoTried: r['autoTried'] } : {}) }
    } catch {
      return {}
    }
  }

  /** Keeps the file's autoTried unless state has its own (slice 174 B5). Returns whether the write worked. */
  private writeState(state: State): boolean {
    try {
      mkdirSync(this.updatesDir, { recursive: true })
      const autoTried = 'autoTried' in state ? state.autoTried : this.readState().autoTried
      const out: State = { ...state }
      if (autoTried !== undefined) out.autoTried = autoTried
      writeFileSync(this.statePath(), JSON.stringify(out, null, 2) + '\n')
      return true
    } catch (error) {
      log('warn', 'updates', 'could not write state.json', { error: message(error) })
      return false
    }
  }

  /** B13: what the helper left. The file is a Dozer-owned state file, not data: a hard delete (P13). */
  private readLastResult(): { version: string; outcome: string; step: string } | undefined {
    const file = join(this.updatesDir, 'last-result.json')
    if (!existsSync(file)) return undefined
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
      if (typeof raw['version'] !== 'string' || typeof raw['outcome'] !== 'string') return undefined
      const result = { version: raw['version'], outcome: raw['outcome'], step: typeof raw['step'] === 'string' ? raw['step'] : '' }
      log('info', 'updates', 'the update helper ran', { version: result.version, outcome: result.outcome, step: result.step })
      return result
    } catch {
      return undefined
    } finally {
      rmSync(file, { force: true })
    }
  }
}
