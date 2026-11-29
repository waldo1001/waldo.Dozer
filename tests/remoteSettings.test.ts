import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' }, ipcMain: { handle: () => undefined }, BrowserWindow: { getAllWindows: () => [] } }))
import { loadAppSettings, saveAppSettings } from '../src/main/appSettings/store'
import { parseSettingsChanges } from '../src/main/appSettings/validate'
import { remoteSupported, shouldServe } from '../src/main/remote/hostInstance'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'claunes-rset-'))
  dirs.push(d)
  return d
}

describe('remoteHost setting (122c, B2.1)', () => {
  it('a file without the key gives remoteHost false', () => {
    const file = join(tmp(), 'app-settings.json')
    writeFileSync(file, JSON.stringify({ usageMeter: false }))
    expect(loadAppSettings(file).remoteHost).toBe(false)
    expect(loadAppSettings(join(tmp(), 'missing.json')).remoteHost).toBe(false)
  })

  it('a stored true is read back and survives a save', () => {
    const file = join(tmp(), 'app-settings.json')
    saveAppSettings(file, { ...loadAppSettings(file), remoteHost: true })
    expect(loadAppSettings(file).remoteHost).toBe(true)
    writeFileSync(file, JSON.stringify({ remoteHost: 'yes' }))
    expect(loadAppSettings(file).remoteHost).toBe(false)
  })

  it('parseSettingsChanges accepts a boolean and rejects anything else', () => {
    expect(parseSettingsChanges({ remoteHost: true })).toEqual({ remoteHost: true })
    expect(() => parseSettingsChanges({ remoteHost: 'yes' })).toThrow('remoteHost must be true or false')
  })
})

describe('shouldServe (122c, B2.2, P14)', () => {
  it('a normal copy serves when the switch is on', () => {
    expect(shouldServe({ remoteHost: true }, {}, 'darwin')).toBe(true)
    expect(shouldServe({ remoteHost: false }, {}, 'darwin')).toBe(false)
  })

  it('a normal copy ignores CLAUNES_REMOTE_HOST', () => {
    expect(shouldServe({ remoteHost: false }, { CLAUNES_REMOTE_HOST: '1' }, 'darwin')).toBe(false)
  })

  it('a test copy serves only with CLAUNES_REMOTE_HOST=1, whatever the setting', () => {
    expect(shouldServe({ remoteHost: true }, { CLAUNES_TEST_COPY: '1' }, 'darwin')).toBe(false)
    expect(shouldServe({ remoteHost: false }, { CLAUNES_TEST_COPY: '1', CLAUNES_REMOTE_HOST: '1' }, 'darwin')).toBe(true)
    expect(shouldServe({ remoteHost: false }, { CLAUNES_FAKE_SDK: '1', CLAUNES_REMOTE_HOST: '1' }, 'darwin')).toBe(true)
    expect(shouldServe({ remoteHost: true }, { CLAUNES_TEST_COPY: '1', CLAUNES_REMOTE_HOST: '0' }, 'darwin')).toBe(false)
  })

  it('never off a Mac', () => {
    expect(shouldServe({ remoteHost: true }, {}, 'win32')).toBe(false)
    expect(shouldServe({ remoteHost: true }, {}, 'linux')).toBe(false)
    expect(remoteSupported('darwin')).toBe(true)
    expect(remoteSupported('win32')).toBe(false)
  })
})
