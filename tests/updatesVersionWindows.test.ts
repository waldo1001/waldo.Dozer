import { describe, expect, it } from 'vitest'
import { updateSeams, updatesAllowed, windowsInstallDir } from '../src/main/updates/version'

const LOCAL = 'C:\\Users\\a\\AppData\\Local'
const DIR = `${LOCAL}\\Programs\\Claunes Agents`
const env = { LOCALAPPDATA: LOCAL }
const allowed = (exePath: string, e: NodeJS.ProcessEnv = env, isPackaged = true): boolean => updatesAllowed({ isPackaged, exePath, env: e, platform: 'win32' })

describe('windowsInstallDir (slice 118 B8)', () => {
  it('is <LOCALAPPDATA>\\Programs\\Claunes Agents', () => {
    expect(windowsInstallDir({ LOCALAPPDATA: LOCAL })).toBe(DIR)
  })
  it('is null without LOCALAPPDATA', () => {
    expect(windowsInstallDir({})).toBeNull()
    expect(windowsInstallDir({ LOCALAPPDATA: '' })).toBeNull()
  })
})

describe('updatesAllowed on win32', () => {
  it('is true for the exe in the install folder', () => {
    expect(allowed(`${DIR}\\Claunes Agents.exe`)).toBe(true)
  })
  it('ignores case', () => {
    expect(allowed('c:\\users\\A\\appdata\\local\\programs\\claunes agents\\x.exe')).toBe(true)
  })
  it('is false for a sibling folder with the same prefix and for builds', () => {
    expect(allowed(`${LOCAL}\\Programs\\Claunes Agents2\\x.exe`)).toBe(false)
    expect(allowed(`${LOCAL}\\x\\builds\\20261128-010101\\win-unpacked\\Claunes Agents.exe`)).toBe(false)
  })
  it('is false for a test copy, an unpackaged app and no LOCALAPPDATA', () => {
    expect(allowed(`${DIR}\\Claunes Agents.exe`, { ...env, CLAUNES_TEST_COPY: '1' })).toBe(false)
    expect(allowed(`${DIR}\\Claunes Agents.exe`, env, false)).toBe(false)
    expect(allowed(`${DIR}\\Claunes Agents.exe`, {})).toBe(false)
  })
  it('linux is false; darwin is as before', () => {
    expect(updatesAllowed({ isPackaged: true, exePath: `${DIR}\\Claunes Agents.exe`, env, platform: 'linux' })).toBe(false)
    const exe = '/Applications/Claunes Agents.app/Contents/MacOS/Claunes Agents'
    expect(updatesAllowed({ isPackaged: true, exePath: exe, env: {}, platform: 'darwin' })).toBe(true)
    expect(updatesAllowed({ isPackaged: true, exePath: exe, env: { CLAUNES_TEST_COPY: '1' }, platform: 'darwin' })).toBe(false)
  })
})

describe('updateSeams on win32', () => {
  it('returns the no-seam value', () => {
    expect(updateSeams({ CLAUNES_TEST_COPY: '1', CLAUNES_UPDATE_TARGET: 'C:\\x', CLAUNES_UPDATE_GH: 'gh' }, 'C:\\Users\\a', 'win32')).toEqual({ skipGatekeeper: false, noOpen: false })
  })
})
