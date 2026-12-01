import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))

import { UpdateService, type UpdateDeps } from '../src/main/updates/service'
import { WINDOWS_APP_ENTRIES, isWindowsBuildFolder, windowsUpdateRefusal } from '../src/main/updates/windowsAppFolder'

// Slice 130a (decisions 1519-1527): pure, every host. Windows paths are handled with path.win32 on any OS.
const input = (over: Partial<Parameters<typeof windowsUpdateRefusal>[0]> = {}): Parameters<typeof windowsUpdateRefusal>[0] => ({
  isPackaged: true,
  exePath: 'D:\\Tools\\Claunes\\Claunes Agents.exe',
  env: {},
  arch: 'x64',
  entries: [...WINDOWS_APP_ENTRIES],
  ...over
})

describe('WINDOWS_APP_ENTRIES (B2)', () => {
  it('holds the 19 top-level names of a packaged Windows copy, in order', () => {
    expect([...WINDOWS_APP_ENTRIES]).toEqual([
      'Claunes Agents.exe',
      'LICENSE.electron.txt',
      'LICENSES.chromium.html',
      'chrome_100_percent.pak',
      'chrome_200_percent.pak',
      'd3dcompiler_47.dll',
      'dxcompiler.dll',
      'electron_wer.dll',
      'ffmpeg.dll',
      'icudtl.dat',
      'locales',
      'resources',
      'resources.pak',
      'snapshot_blob.bin',
      'v8_context_snapshot.bin',
      'version',
      'vk_swiftshader.dll',
      'vk_swiftshader_icd.json',
      'vulkan-1.dll'
    ])
    expect(WINDOWS_APP_ENTRIES).toHaveLength(19)
  })
})

describe('windowsUpdateRefusal (B1)', () => {
  it('is null for any folder that holds only the app: D:, Program Files, upper-case entries', () => {
    expect(windowsUpdateRefusal(input())).toBeNull()
    expect(windowsUpdateRefusal(input({ exePath: 'C:\\Program Files\\Claunes Agents\\Claunes Agents.exe' }))).toBeNull()
    expect(windowsUpdateRefusal(input({ entries: WINDOWS_APP_ENTRIES.map((n) => n.toUpperCase()) }))).toBeNull()
  })

  it('refuses in order: unpackaged, test copy, arch', () => {
    expect(windowsUpdateRefusal(input({ isPackaged: false }))).toEqual({ reason: 'unpackaged' })
    expect(windowsUpdateRefusal(input({ env: { CLAUNES_TEST_COPY: '1' } }))).toEqual({ reason: 'test' })
    expect(windowsUpdateRefusal(input({ arch: 'arm64' }))).toEqual({ reason: 'arch', detail: 'arm64' })
    expect(windowsUpdateRefusal(input({ isPackaged: false, env: { CLAUNES_TEST_COPY: '1' } }))).toEqual({ reason: 'unpackaged' })
    expect(windowsUpdateRefusal(input({ env: { CLAUNES_TEST_COPY: '1' }, arch: 'arm64' }))).toEqual({ reason: 'test' })
  })

  it('refuses a win-unpacked folder (a build) in any case', () => {
    expect(windowsUpdateRefusal(input({ exePath: 'D:\\src\\builds\\20261201-101010\\win-unpacked\\Claunes Agents.exe' }))).toEqual({ reason: 'build' })
    expect(windowsUpdateRefusal(input({ exePath: 'D:\\src\\dist\\WIN-UNPACKED\\x.exe' }))).toEqual({ reason: 'build' })
    expect(isWindowsBuildFolder('D:\\src\\dist\\win-unpacked')).toBe(true)
    expect(isWindowsBuildFolder('D:\\src\\dist\\Claunes')).toBe(false)
  })

  it('refuses a drive root, a network folder and an unreadable folder as `location`', () => {
    expect(windowsUpdateRefusal(input({ exePath: 'C:\\Claunes Agents.exe' }))).toEqual({ reason: 'location' })
    expect(windowsUpdateRefusal(input({ exePath: '\\\\server\\share\\Claunes\\Claunes Agents.exe' }))).toEqual({ reason: 'location' })
    expect(windowsUpdateRefusal(input({ entries: null }))).toEqual({ reason: 'location' })
  })

  it('names the first foreign entry after sorting', () => {
    expect(windowsUpdateRefusal(input({ entries: [...WINDOWS_APP_ENTRIES, 'zeta.txt', 'notes.txt'] }))).toEqual({ reason: 'foreign', detail: 'notes.txt' })
  })
})

describe('UpdateService with a refusal (B4)', () => {
  const deps = (over: Partial<UpdateDeps>): UpdateDeps =>
    ({
      home: 'C:\\h',
      current: '0.19.5',
      allowed: false,
      arch: 'x64',
      platform: 'win32',
      target: 'D:\\Tools\\Claunes',
      seams: { skipGatekeeper: false, noOpen: false },
      autoUpdate: () => true,
      emit: () => undefined,
      now: () => new Date(),
      setTimer: () => ({ clear: () => undefined }),
      ...over
    }) as unknown as UpdateDeps

  it('carries reason and detail into unsupported, at construction and after start()', () => {
    const service = new UpdateService(deps({ refusal: { reason: 'foreign', detail: 'a' } }))
    expect(service.status()).toEqual({ kind: 'unsupported', reason: 'foreign', detail: 'a' })
    service.start()
    expect(service.status()).toEqual({ kind: 'unsupported', reason: 'foreign', detail: 'a' })
  })

  it('stays a bare unsupported without a refusal', () => {
    const service = new UpdateService(deps({}))
    service.start()
    expect(service.status()).toEqual({ kind: 'unsupported' })
  })
})
