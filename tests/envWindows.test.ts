import { describe, expect, it } from 'vitest'
import { SCRUBBED_ENV_NAMES, SCRUBBED_ENV_PREFIXES, WINDOWS_KEPT_ENV_NAMES, appBundleOf, buildSessionEnv } from '../src/main/profiles/env'

const base = { SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\t', TEMP: 'C:\\T', PATH: 'C:\\bin', FOO: 'x' }

describe('buildSessionEnv on Windows (slice 117a, B1)', () => {
  it('keeps the Windows system variables and drops the rest', () => {
    const env = buildSessionEnv({ base, configDir: 'C:\\c', platform: 'win32', appBundlePath: 'C:\\app' })
    expect(env['SystemRoot']).toBe('C:\\Windows')
    expect(env['USERPROFILE']).toBe('C:\\Users\\t')
    expect(env['TEMP']).toBe('C:\\T')
    expect(env['PATH']).toBe('C:\\bin')
    expect(env['CLAUDE_CONFIG_DIR']).toBe('C:\\c')
    expect(env['FOO']).toBeUndefined()
  })
  it('keeps none of them on darwin', () => {
    const env = buildSessionEnv({ base, configDir: '/c', platform: 'darwin', appBundlePath: '/app' })
    expect(env['SystemRoot']).toBeUndefined()
    expect(env['USERPROFILE']).toBeUndefined()
    expect(env['TEMP']).toBeUndefined()
  })
  it('lists exactly the 26 names of B1, in order, none of them scrubbed', () => {
    expect(WINDOWS_KEPT_ENV_NAMES).toEqual([
      'SystemRoot', 'windir', 'SystemDrive', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramData',
      'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432',
      'TEMP', 'TMP', 'ComSpec', 'PATHEXT', 'OS', 'PROCESSOR_ARCHITECTURE', 'NUMBER_OF_PROCESSORS', 'USERNAME', 'USERDOMAIN',
      'COMPUTERNAME', 'PSModulePath'
    ])
    for (const name of WINDOWS_KEPT_ENV_NAMES) {
      expect((SCRUBBED_ENV_NAMES as readonly string[]).includes(name)).toBe(false)
      expect(SCRUBBED_ENV_PREFIXES.some((p) => name.startsWith(p))).toBe(false)
    }
  })
  it('never passes a credential, and does not throw', () => {
    const env = buildSessionEnv({ base: { ...base, ANTHROPIC_API_KEY: 'sk-x' }, configDir: 'C:\\c', platform: 'win32', appBundlePath: 'C:\\app' })
    expect(env['ANTHROPIC_API_KEY']).toBeUndefined()
  })
})

describe('appBundleOf on Windows (B2)', () => {
  it('is the folder of the exe', () => {
    expect(appBundleOf('C:\\b\\20261126-120000\\win-unpacked\\Claunes Agents.exe', 'win32')).toBe('C:\\b\\20261126-120000\\win-unpacked')
  })
  it('still cuts at .app on darwin', () => {
    expect(appBundleOf('/x/Claunes Agents.app/Contents/MacOS/Claunes Agents', 'darwin')).toBe('/x/Claunes Agents.app')
  })
})
