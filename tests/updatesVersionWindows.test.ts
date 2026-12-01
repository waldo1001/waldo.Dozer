import { describe, expect, it } from 'vitest'
import { updateSeams, updatesAllowed } from '../src/main/updates/version'

const LOCAL = 'C:\\Users\\a\\AppData\\Local'
const DIR = `${LOCAL}\\Programs\\Claunes Agents`
const env = { LOCALAPPDATA: LOCAL }
const allowed = (exePath: string, e: NodeJS.ProcessEnv = env, isPackaged = true): boolean => updatesAllowed({ isPackaged, exePath, env: e, platform: 'win32' })

describe('updatesAllowed on win32 (slice 130a B1: windowsUpdateRefusal decides)', () => {
  it('is false for the former %LOCALAPPDATA% path and for anything else', () => {
    expect(allowed(`${DIR}\\Claunes Agents.exe`)).toBe(false)
    expect(allowed('D:\\Tools\\Claunes\\Claunes Agents.exe')).toBe(false)
    expect(allowed(`${DIR}\\Claunes Agents.exe`, { ...env, CLAUNES_TEST_COPY: '1' })).toBe(false)
    expect(allowed(`${DIR}\\Claunes Agents.exe`, env, false)).toBe(false)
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
