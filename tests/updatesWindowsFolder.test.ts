import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))

import { UpdateService, type UpdateDeps } from '../src/main/updates/service'
import { WINDOWS_APP_ENTRIES, isWindowsBuildFolder, windowsUpdateRefusal } from '../src/main/updates/windowsAppFolder'
import { useScratch } from './updatesHelpers'

const scratch = useScratch()
const entries = (): string[] => [...WINDOWS_APP_ENTRIES]
const ask = (exePath: string, over: Partial<Parameters<typeof windowsUpdateRefusal>[0]> = {}): ReturnType<typeof windowsUpdateRefusal> =>
  windowsUpdateRefusal({ isPackaged: true, exePath, env: {}, arch: 'x64', entries: entries(), ...over })

describe('windowsUpdateRefusal (slice 130 B1)', () => {
  it('is null for any folder holding only the app', () => {
    expect(ask('D:\\Tools\\Claunes\\Claunes Agents.exe')).toBeNull()
    expect(ask('C:\\Program Files\\Claunes Agents\\Claunes Agents.exe')).toBeNull()
    expect(ask('D:\\Tools\\Claunes\\Claunes Agents.exe', { entries: entries().map((e) => e.toUpperCase()) })).toBeNull()
  })
  it('a folder with Dozer.exe is as good as one with the old exe (slice 190e)', () => {
    const dozer = entries().map((e) => (e === 'Claunes Agents.exe' ? 'Dozer.exe' : e)) // old name
    expect(WINDOWS_APP_ENTRIES).toContain('Dozer.exe')
    expect(WINDOWS_APP_ENTRIES).toContain('Claunes Agents.exe') // old name
    expect(ask('D:\\Tools\\Dozer\\Dozer.exe', { entries: dozer })).toBeNull()
  })
  it('refuses by reason, in order', () => {
    expect(ask('D:\\x\\a.exe', { isPackaged: false })).toEqual({ reason: 'unpackaged' })
    expect(ask('D:\\x\\a.exe', { env: { DOZER_TEST_COPY: '1' } })).toEqual({ reason: 'test' })
    expect(ask('D:\\x\\a.exe', { arch: 'arm64' })).toEqual({ reason: 'arch', detail: 'arm64' })
    expect(ask('D:\\x\\a.exe', { isPackaged: false, env: { DOZER_TEST_COPY: '1' } })).toEqual({ reason: 'unpackaged' })
  })
  it('refuses a build folder', () => {
    expect(ask('C:\\w\\builds\\20261201-101010\\win-unpacked\\Claunes Agents.exe')).toEqual({ reason: 'build' })
    expect(ask('C:\\w\\dist\\WIN-UNPACKED\\x.exe')).toEqual({ reason: 'build' })
    expect(isWindowsBuildFolder('C:\\w\\dist\\Win-Unpacked')).toBe(true)
    expect(isWindowsBuildFolder('C:\\w\\dist\\win-unpacked2')).toBe(false)
  })
  it('refuses a drive root, a network folder and an unreadable folder', () => {
    expect(ask('C:\\Claunes Agents.exe')).toEqual({ reason: 'location' })
    expect(ask('\\\\server\\share\\Claunes\\Claunes Agents.exe')).toEqual({ reason: 'location' })
    expect(ask('D:\\Tools\\Claunes\\Claunes Agents.exe', { entries: null })).toEqual({ reason: 'location' })
  })
  it('names the first foreign entry', () => {
    expect(ask('D:\\Tools\\Claunes\\Claunes Agents.exe', { entries: [...entries(), 'zeta.txt', 'notes.txt'] })).toEqual({ reason: 'foreign', detail: 'notes.txt' })
  })
  it('WINDOWS_APP_ENTRIES holds the 20 names', () => {
    expect(WINDOWS_APP_ENTRIES).toEqual([
      'Claunes Agents.exe', 'Dozer.exe', 'LICENSE.electron.txt', 'LICENSES.chromium.html', 'chrome_100_percent.pak', 'chrome_200_percent.pak', 'd3dcompiler_47.dll',
      'dxcompiler.dll', 'electron_wer.dll', 'ffmpeg.dll', 'icudtl.dat', 'locales', 'resources', 'resources.pak', 'snapshot_blob.bin', 'v8_context_snapshot.bin',
      'version', 'vk_swiftshader.dll', 'vk_swiftshader_icd.json', 'vulkan-1.dll'
    ])
  })
})

describe('UpdateService refusal (slice 130 B4)', () => {
  function service(refusal?: UpdateDeps['refusal']): UpdateService {
    const home = scratch()
    mkdirSync(home, { recursive: true })
    const deps: UpdateDeps = {
      home, current: '0.7.2', allowed: false, arch: 'x64', platform: 'win32', target: join(home, 't'), seams: { skipGatekeeper: false, noOpen: false },
      autoUpdate: () => true, loginPath: async () => undefined, gh: async () => ({ kind: 'ok', stdout: '' }), verify: async () => ({ ok: false, check: 'x' }) as never,
      trash: async () => undefined, copyApp: async () => undefined, emit: () => undefined, now: () => new Date('2026-12-01T10:00:00Z'), setTimer: () => ({ clear: () => undefined }),
      ...(refusal ? { refusal } : {})
    }
    return new UpdateService(deps)
  }
  it('carries reason and detail into unsupported', () => {
    const s = service({ reason: 'foreign', detail: 'a' })
    s.start()
    expect(s.status()).toEqual({ kind: 'unsupported', reason: 'foreign', detail: 'a' })
  })
  it('is plain unsupported without a refusal', () => {
    const s = service()
    s.start()
    expect(s.status()).toEqual({ kind: 'unsupported' })
  })
})
