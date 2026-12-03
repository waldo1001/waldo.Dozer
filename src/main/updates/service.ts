import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { UpdateStatus } from '../../shared/contracts'
import { log } from '../platform/log'
import { originalFs } from '../platform/originalFs'
import { GH_DOWNLOAD_MS, GH_LOOKUP_MS, type GhResult } from './gh'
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
  /** Slice 118 B11: copies the verified app folder to the stage. Mac: `ditto` (the exported `ditto`); Windows: a recursive `fs.cp`. */
  copyApp(from: string, to: string): Promise<void>
  emit(status: UpdateStatus): void
  now(): Date
  setTimer(fn: () => void, ms: number): { clear(): void }
}

interface State {
  skipped?: string
  check?: string
}

const VERSION_DIR = /^\d+\.\d+\.\d+$/
/** Hex, as `download()` names it and as the Recycle Bin guard (`recycleInUpdatesCommand`) accepts it. */
const DOWNLOAD_DIR = /^\.download-[0-9a-f]{6}$/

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
  /** The start-up sweep of left-over download folders (runs in the background; tests await it). */
  private sweep: Promise<void> = Promise.resolve()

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
    // No check runs yet (the first is a timer away), so no download folder of this run can exist.
    this.sweep = this.sweepDownloads()
    const result = this.readLastResult()
    if (result && result.outcome === 'unverified') {
      this.writeState({ skipped: result.version, check: result.step })
      this.current = { kind: 'unverified', current: this.deps.current, version: result.version, check: result.step }
    } else if (!this.deps.autoUpdate()) {
      this.current = { kind: 'off', current: this.deps.current }
    }
    if (this.deps.autoUpdate()) this.schedule(this.deps.seams.firstMs ?? FIRST_CHECK_MS)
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
    await this.download(version)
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
      await this.removeDownload(dir)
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
      // The earlier stage, if any, is already in the Trash: nothing is ready any more.
      await this.removeDownload(dir)
      this.staged = undefined
      this.current = { kind: 'idle', current, checkedAt: null }
      return this.report({ kind: 'failed', current, reason: message(error).slice(0, 200), checkedAt: this.deps.now().toISOString() })
    }
    await this.removeDownload(dir)
    this.staged = version
    this.set({ kind: 'ready', current, version })
    log('info', 'updates', 'update ready', { version })
  }

  /** B10: the bundle goes to `<home>/updates/<X>/Claunes Agents.app` (Windows, slice 118 B11: the folder `Claunes Agents`); any other staged version goes to the Trash. */
  private async stage(version: string, app: string): Promise<void> {
    for (const name of readdirSync(this.updatesDir)) {
      if (VERSION_DIR.test(name)) await this.deps.trash(join(this.updatesDir, name))
    }
    const folder = join(this.updatesDir, version)
    mkdirSync(folder)
    await this.deps.copyApp(app, join(folder, this.deps.platform === 'win32' ? 'Claunes Agents' : 'Claunes Agents.app'))
  }

  /**
   * P13: our own `.download-xxxxxx` folder of this check, guarded by name, is the one hard delete (decision 87). Through
   * `original-fs`: the unpacked app holds `resources/app.asar`, which Electron's `fs` cannot delete (EPERM). Async, so it
   * never blocks the main process, and without `maxRetries`: in Electron the async rm with retries never settles on a locked
   * file (a check would hang), while without them it fails at once with EBUSY. Never rejects: a leftover folder goes to the
   * Trash at the next start, and a failed cleanup must not hide the result of the check.
   */
  private async removeDownload(dir: string): Promise<void> {
    const name = basename(dir)
    if (!DOWNLOAD_DIR.test(name) || dir !== join(this.updatesDir, name)) return
    try {
      await originalFs.promises.rm(dir, { recursive: true, force: true })
    } catch (error) {
      log('warn', 'updates', 'could not remove the download folder', { name, error: message(error) })
    }
  }

  /**
   * Download folders an earlier run left (a crash, a quit mid-download, a Trash that refused an unverified download, or the
   * asar EPERM before this fix). To the Trash, not a hard delete: an unverified download is meant to stay recoverable. In
   * the background, one by one; the names are read now, before any check of this run can create a folder.
   */
  private sweepDownloads(): Promise<void> {
    let names: string[]
    try {
      names = readdirSync(this.updatesDir).filter((name) => DOWNLOAD_DIR.test(name))
    } catch {
      return Promise.resolve()
    }
    return (async () => {
      for (const name of names) {
        await this.deps.trash(join(this.updatesDir, name)).catch((error) => log('warn', 'updates', 'could not trash a left-over download', { name, error: message(error) }))
      }
    })()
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
    if (this.deps.platform === 'win32') return this.startWindowsHelper(pid, this.current.version)
    const { seams } = this.deps
    const env: Record<string, string> = { PATH: process.env['PATH'] ?? '/usr/bin:/bin:/usr/sbin:/sbin' }
    if (process.env['HOME']) env['HOME'] = process.env['HOME']
    if (process.env['USER']) env['USER'] = process.env['USER']
    if (seams.team) env['CLAUNES_UPDATE_TEAM'] = seams.team
    if (seams.skipGatekeeper) env['CLAUNES_UPDATE_SKIP_GATEKEEPER'] = '1'
    if (seams.noOpen) env['CLAUNES_UPDATE_NO_OPEN'] = '1'
    try {
      spawnHelper({
        home: this.deps.home,
        pid,
        staged: join(this.updatesDir, this.current.version, 'Claunes Agents.app'),
        target: this.deps.target,
        version: this.current.version,
        reopen: this.reopen,
        env
      })
    } catch (error) {
      log('error', 'updates', 'could not start the update helper', { error: message(error) })
    }
  }

  /** Slice 118 B10: the PowerShell helper; it gets its own small environment inside `spawnWindowsHelper`. */
  private startWindowsHelper(pid: number, version: string): void {
    try {
      spawnWindowsHelper({
        home: this.deps.home,
        pid,
        staged: join(this.updatesDir, version, 'Claunes Agents'),
        target: this.deps.target,
        version,
        reopen: this.reopen,
        appEntries: [...WINDOWS_APP_ENTRIES],
        env: process.env
      })
    } catch (error) {
      log('error', 'updates', 'could not start the update helper', { error: message(error) })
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
      return { ...(typeof r['skipped'] === 'string' ? { skipped: r['skipped'] } : {}), ...(typeof r['check'] === 'string' ? { check: r['check'] } : {}) }
    } catch {
      return {}
    }
  }

  private writeState(state: State): void {
    try {
      mkdirSync(this.updatesDir, { recursive: true })
      writeFileSync(this.statePath(), JSON.stringify(state, null, 2) + '\n')
    } catch (error) {
      log('warn', 'updates', 'could not write state.json', { error: message(error) })
    }
  }

  /** B13: what the helper left. The file is a Claunes-owned state file, not data: a hard delete (P13). */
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
