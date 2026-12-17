import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '../src/shared/contracts'

const spawnHelper = vi.hoisted(() => vi.fn())
const logged = vi.hoisted(() => [] as unknown[][])
vi.mock('../src/main/platform/log', () => ({ log: (...args: unknown[]) => logged.push(args) }))
vi.mock('../src/main/updates/helper', async (importOriginal) => ({ ...(await importOriginal<typeof import('../src/main/updates/helper')>()), spawnHelper }))

import { EventEmitter } from 'node:events'
import { QuitGuard } from '../src/main/overview/quitGuard'
import type { GhResult } from '../src/main/updates/gh'
import { installUpdateOnQuit } from '../src/main/updates/quit'
import { CHECK_EVERY_MS, FIRST_CHECK_MS, UpdateService, ditto, type UpdateDeps } from '../src/main/updates/service'
import { readBundleId, type verifyRelease } from '../src/main/updates/verify'
import { useScratch, writeFakeBundle } from './updatesHelpers'
import { namesFor } from '../src/main/updates/appNames'

const scratch = useScratch()
// Staging a download copies the bundle with macOS `ditto` (src/main/updates/service.ts); the Windows updater is slice 118.
const needsDitto = it.skipIf(process.platform === 'win32')

interface Timer {
  fn: () => void
  ms: number
  cleared: boolean
}

interface Rig {
  home: string
  service: UpdateService
  deps: UpdateDeps
  ghCalls: string[][]
  statuses: UpdateStatus[]
  timers: Timer[]
  trashed: string[]
  verifyCalls: string[]
  auto: { on: boolean }
  /** What `api` answers; `download` what `release download` does. */
  api: { result: GhResult }
  download: { result: GhResult | 'ok' }
  verify: { result: Awaited<ReturnType<typeof verifyRelease>> | 'ok' }
}

function rig(opts: { allowed?: boolean; auto?: boolean; tag?: string; firstMs?: number; arch?: string; target?: string } = {}): Rig {
  const home = scratch()
  const trashDir = join(home, '..', `trash-${Math.random().toString(36).slice(2)}`)
  mkdirSync(trashDir, { recursive: true })
  const ghCalls: string[][] = []
  const statuses: UpdateStatus[] = []
  const timers: Timer[] = []
  const trashed: string[] = []
  const verifyCalls: string[] = []
  const auto = { on: opts.auto ?? true }
  const api: Rig['api'] = { result: { kind: 'ok', stdout: `${opts.tag ?? 'v0.7.3'}\n` } }
  const download: Rig['download'] = { result: 'ok' }
  const verify: Rig['verify'] = { result: 'ok' }
  let n = 0
  const deps: UpdateDeps = {
    home,
    current: '0.7.2',
    allowed: opts.allowed ?? true,
    arch: opts.arch ?? 'arm64',
    platform: 'darwin',
    target: opts.target ?? '/tmp/scratch/Claunes Agents.app',
    seams: { skipGatekeeper: false, noOpen: false, ...(opts.firstMs ? { firstMs: opts.firstMs } : {}) },
    autoUpdate: () => auto.on,
    loginPath: async () => '/x/bin',
    gh: async (args) => {
      ghCalls.push(args)
      if (args[0] === 'api') return api.result
      const dir = args[args.indexOf('-D') + 1]!
      if (download.result !== 'ok') return download.result
      const bundle = `${namesFor(args[2]!.slice(1)).app}.app`
      mkdirSync(join(dir, 'x', bundle, 'Contents'), { recursive: true })
      writeFileSync(join(dir, 'x', bundle, 'Contents', 'Info.plist'), 'plist')
      return { kind: 'ok', stdout: '' }
    },
    verify: async (dir, version) => {
      verifyCalls.push(`${dir}|${version}`)
      return verify.result === 'ok' ? { ok: true, app: join(dir, 'x', `${namesFor(version).app}.app`) } : verify.result
    },
    bundleId: readBundleId,
    trash: async (path) => {
      trashed.push(path)
      renameSync(path, join(trashDir, `${n++}-${path.split('/').pop()}`))
    },
    // The Mac stage is the real `ditto` (instance.ts passes the same function).
    copyApp: ditto,
    emit: (status) => statuses.push(status),
    now: () => new Date('2026-11-07T13:32:00Z'),
    setTimer: (fn, ms) => {
      const timer: Timer = { fn, ms, cleared: false }
      timers.push(timer)
      return { clear: () => (timer.cleared = true) }
    }
  }
  return { home, service: new UpdateService(deps), deps, ghCalls, statuses, timers, trashed, verifyCalls, auto, api, download, verify }
}

const live = (r: Rig) => r.timers.filter((t) => !t.cleared)
const apiCalls = (r: Rig) => r.ghCalls.filter((c) => c[0] === 'api')
const downloadCalls = (r: Rig) => r.ghCalls.filter((c) => c[0] === 'release')
const stage = (r: Rig, v: string) => join(r.home, 'updates', v, `${namesFor(v).app}.app`)

beforeEach(() => {
  spawnHelper.mockReset()
  logged.length = 0
})

describe('which copy', () => {
  it('start() with allowed false gives unsupported and never calls gh, even on check(true)', async () => {
    const r = rig({ allowed: false })
    r.service.start()
    expect(r.service.status()).toEqual({ kind: 'unsupported' })
    expect(r.timers).toEqual([])
    await r.service.check(true)
    expect(r.ghCalls).toEqual([])
    expect(r.service.status()).toEqual({ kind: 'unsupported' })
  })
})

describe('leftover downloads (decision 1642)', () => {
  it('start() hard-deletes every .download-xxxxxx left in updates/ and nothing else', () => {
    const r = rig()
    const updates = join(r.home, 'updates')
    for (const name of ['.download-f89e23', '.download-0a1b2c']) {
      mkdirSync(join(updates, name, 'x'), { recursive: true })
      writeFileSync(join(updates, name, 'x', 'file'), 'data')
    }
    mkdirSync(join(updates, '0.7.3'), { recursive: true })
    mkdirSync(join(updates, '.download-toolong1'), { recursive: true })
    writeFileSync(join(updates, 'state.json'), '{}\n')
    r.service.start()
    expect(readdirSync(updates).sort()).toEqual(['.download-toolong1', '0.7.3', 'state.json'])
    expect(r.trashed).toEqual([])
  })

  it('start() does not throw when there is no updates folder yet', () => {
    const r = rig()
    expect(() => r.service.start()).not.toThrow()
    expect(existsSync(join(r.home, 'updates'))).toBe(false)
  })

  it('an unsupported copy leaves the updates folder alone', () => {
    const r = rig({ allowed: false })
    mkdirSync(join(r.home, 'updates', '.download-f89e23'), { recursive: true })
    r.service.start()
    expect(existsSync(join(r.home, 'updates', '.download-f89e23'))).toBe(true)
  })
})

describe('arch', () => {
  it('an x64 copy downloads the -intel zip and its .sha256', async () => {
    const r = rig({ arch: 'x64' })
    r.service.start()
    await r.service.check(true)
    const call = downloadCalls(r)[0]!
    const patterns = call.filter((_, i) => call[i - 1] === '-p')
    expect(patterns).toEqual(['waldo.Claunes.Agents-0.7.3-intel.zip', 'waldo.Claunes.Agents-0.7.3-intel.zip.sha256'])
    expect(patterns).not.toContain('waldo.Claunes.Agents-0.7.3.zip')
  })
  it('an arch with no zip name is unsupported and never calls gh', async () => {
    const r = rig({ arch: 'ia32' })
    r.service.start()
    expect(r.service.status()).toEqual({ kind: 'unsupported' })
    expect(r.timers).toEqual([])
    await r.service.check(true)
    expect(r.service.status()).toEqual({ kind: 'unsupported' })
    expect(r.ghCalls).toEqual([])
  })
})

describe('timers', () => {
  it('the first check comes at 60,000 ms, then every 21,600,000 ms', async () => {
    expect(FIRST_CHECK_MS).toBe(60_000)
    expect(CHECK_EVERY_MS).toBe(21_600_000)
    const r = rig({ tag: 'v0.7.2' })
    r.service.start()
    expect(live(r).map((t) => t.ms)).toEqual([60_000])
    expect(r.ghCalls).toEqual([])
    live(r)[0]!.fn()
    await vi.waitFor(() => expect(apiCalls(r)).toHaveLength(1))
    expect(live(r).map((t) => t.ms)).toEqual([21_600_000])
    live(r)[0]!.fn()
    await vi.waitFor(() => expect(apiCalls(r)).toHaveLength(2))
    expect(live(r).map((t) => t.ms)).toEqual([21_600_000])
  })

  it('the seam sets the first delay', () => {
    const r = rig({ firstMs: 2000 })
    r.service.start()
    expect(live(r).map((t) => t.ms)).toEqual([2000])
  })

  it('setAuto(false) stops further calls, check(true) still calls, setAuto(true) schedules after 60,000 ms', async () => {
    const r = rig({ tag: 'v0.7.2' })
    r.service.start()
    r.auto.on = false
    r.service.setAuto(false)
    expect(live(r)).toEqual([])
    await r.service.check(true)
    expect(apiCalls(r)).toHaveLength(1)
    expect(live(r)).toEqual([])
    r.auto.on = true
    r.service.setAuto(true)
    expect(live(r).map((t) => t.ms)).toEqual([60_000])
  })

  it('setAuto(true) after setAuto(false) emits a non-off status at once', () => {
    const r = rig()
    r.service.start()
    r.auto.on = false
    r.service.setAuto(false)
    expect(r.statuses.at(-1)).toEqual({ kind: 'off', current: '0.7.2' })
    r.auto.on = true
    r.service.setAuto(true)
    expect(r.statuses.at(-1)).toEqual({ kind: 'idle', current: '0.7.2', checkedAt: null })
  })

  it('with autoUpdate off at start: status off and no timer', () => {
    const r = rig({ auto: false })
    r.service.start()
    expect(r.service.status()).toEqual({ kind: 'off', current: '0.7.2' })
    expect(live(r)).toEqual([])
  })
})

describe('check outcomes', () => {
  it('asks gh for the latest tag of this repo', async () => {
    const r = rig({ tag: 'v0.7.2' })
    r.service.start()
    await r.service.check(true)
    expect(apiCalls(r)[0]).toEqual(['api', 'repos/waldo1001/waldo.Claunes.Agents/releases/latest', '--jq', '.tag_name'])
  })
  it('missing gives no-gh', async () => {
    const r = rig()
    r.api.result = { kind: 'missing' }
    r.service.start()
    await r.service.check(true)
    expect(r.service.status()).toEqual({ kind: 'no-gh', current: '0.7.2' })
  })
  it('failed gives failed with the reason', async () => {
    const r = rig()
    r.api.result = { kind: 'failed', reason: 'HTTP 404: Not Found' }
    r.service.start()
    await r.service.check(true)
    expect(r.service.status()).toEqual({ kind: 'failed', current: '0.7.2', reason: 'HTTP 404: Not Found', checkedAt: '2026-11-07T13:32:00.000Z' })
  })
  it('an older or equal tag, or an unusable one, gives idle with checkedAt', async () => {
    for (const tag of ['v0.7.2', 'v0.7.1', 'nightly']) {
      const r = rig({ tag })
      r.service.start()
      await r.service.check(true)
      expect(r.service.status()).toEqual({ kind: 'idle', current: '0.7.2', checkedAt: '2026-11-07T13:32:00.000Z' })
      expect(downloadCalls(r)).toEqual([])
    }
  })
})

describe('download, verify, stage', () => {
  needsDitto('a newer tag with verify ok goes checking, downloading, ready; the stage exists and the download folder is gone', async () => {
    const r = rig()
    r.service.start()
    await r.service.check(true)
    expect(r.statuses.map((s) => s.kind)).toEqual(['checking', 'downloading', 'ready'])
    expect(r.service.status()).toEqual({ kind: 'ready', current: '0.7.2', version: '0.7.3' })
    const call = downloadCalls(r)[0]!
    expect(call.slice(0, 5)).toEqual(['release', 'download', 'v0.7.3', '-R', 'waldo1001/waldo.Claunes.Agents'])
    expect(call).toContain('waldo.Claunes.Agents-0.7.3.zip')
    expect(call).toContain('waldo.Claunes.Agents-0.7.3.zip.sha256')
    const dir = call[call.indexOf('-D') + 1]!
    expect(dir).toMatch(new RegExp(`^${r.home}/updates/\\.download-[a-z0-9]{6}$`))
    expect(existsSync(dir)).toBe(false)
    expect(existsSync(join(stage(r, '0.7.3'), 'Contents', 'Info.plist'))).toBe(true)
  })

  needsDitto('another staged version goes to the Trash when a newer one becomes ready', async () => {
    const r = rig({ tag: 'v0.7.3' })
    mkdirSync(join(r.home, 'updates', '0.7.2'), { recursive: true })
    r.service.start()
    await r.service.check(true)
    expect(r.trashed).toEqual([join(r.home, 'updates', '0.7.2')])
    expect(readdirSync(join(r.home, 'updates')).filter((n) => /^\d/.test(n))).toEqual(['0.7.3'])
  })

  needsDitto('a newer one replaces a ready one; an equal or older one changes nothing', async () => {
    const r = rig({ tag: 'v0.7.3' })
    r.service.start()
    await r.service.check(true)
    r.api.result = { kind: 'ok', stdout: 'v0.7.3\n' }
    await r.service.check(true)
    expect(downloadCalls(r)).toHaveLength(1)
    expect(r.service.status()).toMatchObject({ kind: 'ready', version: '0.7.3' })
    r.api.result = { kind: 'ok', stdout: 'v0.7.4\n' }
    await r.service.check(false)
    expect(r.service.status()).toMatchObject({ kind: 'ready', version: '0.7.4' })
    expect(r.trashed).toContain(join(r.home, 'updates', '0.7.3'))
  })

  needsDitto('a failed check while ready keeps ready', async () => {
    const r = rig()
    r.service.start()
    await r.service.check(true)
    r.api.result = { kind: 'failed', reason: 'boom' }
    await r.service.check(true)
    expect(r.service.status()).toMatchObject({ kind: 'ready', version: '0.7.3' })
  })

  it('a failed download gives failed and leaves no download folder', async () => {
    const r = rig()
    r.download.result = { kind: 'failed', reason: 'timed out' }
    r.service.start()
    await r.service.check(true)
    expect(r.service.status()).toMatchObject({ kind: 'failed', reason: 'timed out' })
    expect(readdirSync(join(r.home, 'updates')).filter((n) => n.startsWith('.download-'))).toEqual([])
  })

  it('verify team failure gives unverified with team; the download folder is trashed; state.json has skipped', async () => {
    const r = rig()
    r.verify.result = { ok: false, check: 'team' }
    r.service.start()
    await r.service.check(true)
    expect(r.service.status()).toEqual({ kind: 'unverified', current: '0.7.2', version: '0.7.3', check: 'team' })
    expect(r.trashed).toHaveLength(1)
    expect(r.trashed[0]).toContain('.download-')
    expect(JSON.parse(readFileSync(join(r.home, 'updates', 'state.json'), 'utf8'))).toEqual({ skipped: '0.7.3', check: 'team' })
    expect(existsSync(join(r.home, 'updates', '0.7.3'))).toBe(false)
  })

  needsDitto('the next automatic check makes no download call, also after a restart; check(true) downloads again and clears skipped', async () => {
    const r = rig()
    r.verify.result = { ok: false, check: 'team' }
    r.service.start()
    await r.service.check(true)
    expect(downloadCalls(r)).toHaveLength(1)
    await r.service.check(false)
    expect(downloadCalls(r)).toHaveLength(1)
    expect(r.service.status()).toMatchObject({ kind: 'idle' })

    // A second service on the same home (a restart) still skips.
    const again = new UpdateService(r.deps)
    again.start()
    await again.check(false)
    expect(downloadCalls(r)).toHaveLength(1)

    r.verify.result = 'ok'
    await r.service.check(true)
    expect(downloadCalls(r)).toHaveLength(2)
    expect(r.service.status()).toMatchObject({ kind: 'ready', version: '0.7.3' })
    expect(existsSync(join(r.home, 'updates', 'state.json')) ? JSON.parse(readFileSync(join(r.home, 'updates', 'state.json'), 'utf8')) : {}).not.toHaveProperty('skipped')
  })

  needsDitto('a newer version than the skipped one is downloaded by an automatic check', async () => {
    const r = rig()
    r.verify.result = { ok: false, check: 'SHA-256' }
    r.service.start()
    await r.service.check(true)
    r.api.result = { kind: 'ok', stdout: 'v0.7.4\n' }
    r.verify.result = 'ok'
    await r.service.check(false)
    expect(downloadCalls(r)).toHaveLength(2)
    expect(r.service.status()).toMatchObject({ kind: 'ready', version: '0.7.4' })
  })

  it('a second check while one runs makes no second gh call', async () => {
    const r = rig({ tag: 'v0.7.2' })
    r.service.start()
    const first = r.service.check(true)
    const second = r.service.check(true)
    await Promise.all([first, second])
    expect(apiCalls(r)).toHaveLength(1)
  })
})

describe('restart and quit', () => {
  it('requestRestart() outside ready throws No update is ready.', () => {
    const r = rig()
    r.service.start()
    expect(() => r.service.requestRestart()).toThrow('No update is ready.')
  })

  needsDitto('in ready it sets reopen; clearReopen() then onWillQuit(pid) spawns with reopen 0', async () => {
    const r = rig()
    r.service.start()
    await r.service.check(true)
    r.service.requestRestart()
    r.service.onWillQuit(4242)
    expect(spawnHelper).toHaveBeenCalledTimes(1)
    expect(spawnHelper.mock.calls[0]![0]).toMatchObject({ home: r.home, pid: 4242, staged: stage(r, '0.7.3'), target: '/tmp/scratch/Claunes Agents.app', version: '0.7.3', reopen: true })

    spawnHelper.mockClear()
    r.service.clearReopen()
    r.service.onWillQuit(4242)
    expect(spawnHelper.mock.calls[0]![0]).toMatchObject({ reopen: false })
  })

  needsDitto('the helper gets a small environment: no token, the seams as set', async () => {
    const r = rig()
    r.deps.seams.team = 'not set'
    r.deps.seams.skipGatekeeper = true
    r.deps.seams.noOpen = true
    const service = new UpdateService(r.deps)
    service.start()
    await service.check(true)
    service.onWillQuit(1)
    const env = spawnHelper.mock.calls[0]![0].env as Record<string, string>
    expect(env).toMatchObject({ CLAUNES_UPDATE_TEAM: 'not set', CLAUNES_UPDATE_SKIP_GATEKEEPER: '1', CLAUNES_UPDATE_NO_OPEN: '1' })
    expect(Object.keys(env).sort()).toEqual(['CLAUNES_UPDATE_NO_OPEN', 'CLAUNES_UPDATE_SKIP_GATEKEEPER', 'CLAUNES_UPDATE_TEAM', 'HOME', 'PATH', 'USER'].filter((k) => k in env).sort())
  })

  it('onWillQuit outside ready spawns nothing', () => {
    const r = rig()
    r.service.start()
    r.service.onWillQuit(1)
    expect(spawnHelper).not.toHaveBeenCalled()
  })
})

describe('last-result.json at start', () => {
  it('outcome unverified gives unverified with the skip set, and the file is gone', async () => {
    const r = rig()
    mkdirSync(join(r.home, 'updates'), { recursive: true })
    const file = join(r.home, 'updates', 'last-result.json')
    writeFileSync(file, JSON.stringify({ version: '0.7.3', outcome: 'unverified', step: 'team', at: '2026-11-07T10:00:00Z' }))
    r.service.start()
    expect(r.service.status()).toEqual({ kind: 'unverified', current: '0.7.2', version: '0.7.3', check: 'team' })
    expect(existsSync(file)).toBe(false)
    await r.service.check(false)
    expect(downloadCalls(r)).toHaveLength(0)
  })
  it('another outcome is only logged and removed', () => {
    const r = rig()
    mkdirSync(join(r.home, 'updates'), { recursive: true })
    const file = join(r.home, 'updates', 'last-result.json')
    writeFileSync(file, JSON.stringify({ version: '0.7.3', outcome: 'installed', step: 'done', at: '2026-11-07T10:00:00Z' }))
    r.service.start()
    expect(r.service.status()).toMatchObject({ kind: 'idle' })
    expect(existsSync(file)).toBe(false)
  })
  it('a broken file is removed and ignored', () => {
    const r = rig()
    mkdirSync(join(r.home, 'updates'), { recursive: true })
    const file = join(r.home, 'updates', 'last-result.json')
    writeFileSync(file, 'not json')
    r.service.start()
    expect(r.service.status()).toMatchObject({ kind: 'idle' })
    expect(existsSync(file)).toBe(false)
  })
})

describe('QuitGuard onCancel (decision 22)', () => {
  it('cancel() calls onCancel once', () => {
    const onCancel = vi.fn()
    const guard = new QuitGuard({ list: () => [], quitAll: async () => undefined, showDialog: () => undefined, quit: () => undefined, onCancel })
    guard.cancel()
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
  it('works without onCancel', () => {
    const guard = new QuitGuard({ list: () => [], quitAll: async () => undefined, showDialog: () => undefined, quit: () => undefined })
    expect(() => guard.cancel()).not.toThrow()
  })
})

describe('installUpdateOnQuit', () => {
  it('calls onWillQuit(pid) once at will-quit, and not before', () => {
    const app = new EventEmitter()
    const onWillQuit = vi.fn()
    installUpdateOnQuit(app, 77, () => ({ onWillQuit }))
    expect(onWillQuit).not.toHaveBeenCalled()
    app.emit('will-quit')
    app.emit('will-quit')
    expect(onWillQuit).toHaveBeenCalledTimes(1)
    expect(onWillQuit).toHaveBeenCalledWith(77)
  })
  it('does nothing without a service', () => {
    const app = new EventEmitter()
    installUpdateOnQuit(app, 77, () => undefined)
    expect(() => app.emit('will-quit')).not.toThrow()
  })
})

describe('the log never holds what gh printed (B5)', () => {
  it('a failing gh with a marker in its reason: the status has it, the log does not, only the exit code is logged', async () => {
    const r = rig()
    r.api.result = { kind: 'failed', reason: 'MARKER-9f3a secret', exitCode: 1 }
    r.service.start()
    await r.service.check(true)
    expect(r.service.status()).toMatchObject({ kind: 'failed', reason: 'MARKER-9f3a secret' })
    expect(JSON.stringify(logged)).not.toContain('MARKER-9f3a')
    expect(JSON.stringify(logged)).toContain('"exitCode":1')
  })
  it('a failing download likewise', async () => {
    const r = rig()
    r.download.result = { kind: 'failed', reason: 'MARKER-77b1', exitCode: 2 }
    r.service.start()
    await r.service.check(true)
    expect(r.service.status()).toMatchObject({ kind: 'failed', reason: 'MARKER-77b1' })
    expect(JSON.stringify(logged)).not.toContain('MARKER-77b1')
  })
  it('an unexpected error in a check: the log has no message', async () => {
    const r = rig()
    r.deps.gh = async () => {
      throw new Error('MARKER-c0de')
    }
    const service = new UpdateService(r.deps)
    service.start()
    await service.check(true)
    expect(JSON.stringify(logged)).not.toContain('MARKER-c0de')
  })
})

// Slice 190b: the bridge installs Dozer 1.0.0 beside Claunes Agents.app and never touches another app named Dozer.
describe.skipIf(process.platform === 'win32')('Dozer (slice 190b)', () => {
  const REFUSAL = 'Another app named Dozer is in /Applications. Move or remove it, then press Check now.'

  it('the latest release is 1.0.0 and a foreign Dozer.app exists: no release download call, status failed with the text of rule 5', async () => {
    const place = scratch()
    writeFakeBundle(place, '3.2.1', { bundleId: 'com.other.Dozer' })
    const r = rig({ tag: 'v1.0.0', target: join(place, 'Claunes Agents.app') })
    r.service.start()
    await r.service.check(true)
    expect(downloadCalls(r)).toEqual([])
    expect(r.service.status()).toEqual({ kind: 'failed', current: '0.7.2', reason: REFUSAL, checkedAt: '2026-11-07T13:32:00.000Z' })
    // Nothing was downloaded, so nothing was even made for it.
    expect(existsSync(join(r.home, 'updates'))).toBe(false)
  })

  it('a Dozer.app of ours, or none, does not stop the download; the zip is waldo.Dozer-1.0.0.zip and the stage is Dozer.app', async () => {
    for (const ours of [false, true]) {
      const place = scratch()
      if (ours) writeFakeBundle(place, '0.5.0')
      const r = rig({ tag: 'v1.0.0', target: join(place, 'Claunes Agents.app') })
      r.service.start()
      await r.service.check(true)
      const call = downloadCalls(r)[0]!
      expect(call).toContain('waldo.Dozer-1.0.0.zip')
      expect(call).toContain('waldo.Dozer-1.0.0.zip.sha256')
      expect(r.service.status()).toEqual({ kind: 'ready', current: '0.7.2', version: '1.0.0' })
      expect(existsSync(join(r.home, 'updates', '1.0.0', 'Dozer.app', 'Contents', 'Info.plist'))).toBe(true)
    }
  })

  it('a foreign Dozer.app does not matter for a release below 1.0.0', async () => {
    const place = scratch()
    writeFakeBundle(place, '3.2.1', { bundleId: 'com.other.Dozer' })
    const r = rig({ tag: 'v0.7.3', target: join(place, 'Claunes Agents.app') })
    r.service.start()
    await r.service.check(true)
    expect(downloadCalls(r)).toHaveLength(1)
  })

  it('at a quit the helper gets Dozer.app in the folder of the old target as TARGET and the old target as CURRENT', async () => {
    const r = rig({ tag: 'v1.0.0', target: '/tmp/scratch/Claunes Agents.app' })
    r.service.start()
    await r.service.check(true)
    r.service.onWillQuit(4242)
    expect(spawnHelper).toHaveBeenCalledTimes(1)
    expect(spawnHelper.mock.calls[0]![0]).toMatchObject({ staged: stage(r, '1.0.0'), target: '/tmp/scratch/Dozer.app', current: '/tmp/scratch/Claunes Agents.app', version: '1.0.0' })
  })

  it('for a release below 1.0.0 TARGET and CURRENT are the same bundle', async () => {
    const r = rig({ tag: 'v0.7.3' })
    r.service.start()
    await r.service.check(true)
    r.service.onWillQuit(4242)
    expect(spawnHelper.mock.calls[0]![0]).toMatchObject({ target: '/tmp/scratch/Claunes Agents.app', current: '/tmp/scratch/Claunes Agents.app' })
  })

  it('a copy that is Dozer already (Dozer.app as the target) replaces itself', async () => {
    const r = rig({ tag: 'v1.0.1', target: '/tmp/scratch/Dozer.app' })
    r.service.start()
    await r.service.check(true)
    r.service.onWillQuit(4242)
    expect(spawnHelper.mock.calls[0]![0]).toMatchObject({ target: '/tmp/scratch/Dozer.app', current: '/tmp/scratch/Dozer.app' })
  })
})
