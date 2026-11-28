import { describe, expect, it } from 'vitest'
import { WINDOWS_KEPT_ENV_NAMES } from '../src/main/profiles/env'
import { readFileSync } from 'node:fs'
import { resolveExecutable, updateGhEnv } from '../src/main/updates/gh'

describe('updateGhEnv on win32 (slice 118 B7)', () => {
  const base = { Path: 'C:\\g', SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\U', GH_TOKEN: 'x', GITHUB_TOKEN: 'y', ANTHROPIC_API_KEY: 'z' }
  it('keeps the Windows names, the PATH and the three flags, and no secret', () => {
    expect(updateGhEnv(undefined, base, 'win32')).toEqual({
      SystemRoot: 'C:\\Windows',
      USERPROFILE: 'C:\\U',
      PATH: 'C:\\g',
      GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1',
      NO_COLOR: '1'
    })
  })
  it('PATH wins over Path, and no key outside the allowed list appears', () => {
    const env = updateGhEnv(undefined, { ...base, PATH: 'C:\\p' }, 'win32')
    expect(env['PATH']).toBe('C:\\p')
    const allowed = new Set([...WINDOWS_KEPT_ENV_NAMES, 'PATH', 'GH_PROMPT_DISABLED', 'GH_NO_UPDATE_NOTIFIER', 'NO_COLOR'])
    for (const key of Object.keys(env)) expect(allowed.has(key)).toBe(true)
    expect(Object.keys(env)).not.toContain('GH_TOKEN')
    expect(Object.keys(env)).not.toContain('GITHUB_TOKEN')
    expect(Object.keys(env)).not.toContain('ANTHROPIC_API_KEY')
  })
  it('darwin keeps the POSIX names', () => {
    expect(updateGhEnv('/x/bin', { HOME: '/h', USER: 'u', GH_TOKEN: 't', PATH: '/o' }, 'darwin')).toEqual({
      HOME: '/h',
      USER: 'u',
      PATH: '/x/bin',
      GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1',
      NO_COLOR: '1'
    })
  })
})

describe('resolveExecutable with an explicit platform (pure: a fake isFile, win32 paths)', () => {
  const files = new Set(['C:\\g\\gh.exe', 'C:\\tools\\other.cmd', 'D:\\x\\gh.exe', 'C:\\a b\\gh.exe'])
  const isFile = (p: string): boolean => files.has(p)
  it('a bare name is looked up as <dir>\\<name>.exe on a ; PATH', () => {
    expect(resolveExecutable('gh', 'C:\\nope;C:\\g', 'win32', isFile)).toBe('C:\\g\\gh.exe')
    expect(resolveExecutable('gh', 'C:\\a b;C:\\g', 'win32', isFile)).toBe('C:\\a b\\gh.exe')
  })
  it('.exe only; an empty PATH or a missing file is undefined', () => {
    expect(resolveExecutable('other', 'C:\\tools', 'win32', isFile)).toBeUndefined()
    expect(resolveExecutable('gh', '', 'win32', isFile)).toBeUndefined()
    expect(resolveExecutable('gh', undefined, 'win32', isFile)).toBeUndefined()
  })
  it('a name with a backslash, a slash or a drive letter is used as given when it exists', () => {
    expect(resolveExecutable('D:\\x\\gh.exe', 'C:\\g', 'win32', isFile)).toBe('D:\\x\\gh.exe')
    expect(resolveExecutable('D:\\x\\missing.exe', 'C:\\g', 'win32', isFile)).toBeUndefined()
    expect(resolveExecutable('D:gh.exe', 'C:\\g', 'win32', isFile)).toBeUndefined()
  })
  it('darwin: PATH split on : and a name with / is used as given', () => {
    const posix = (p: string): boolean => p === '/opt/bin/gh' || p === '/usr/local/gh'
    expect(resolveExecutable('gh', '/x:/opt/bin', 'darwin', posix)).toBe('/opt/bin/gh')
    expect(resolveExecutable('/usr/local/gh', undefined, 'darwin', posix)).toBe('/usr/local/gh')
    expect(resolveExecutable('/nonexistent/gh', undefined, 'darwin', posix)).toBeUndefined()
  })
})

describe('runGh spawn options', () => {
  it('hides the console window on Windows (source text: spawn is not injectable)', () => {
    const src = readFileSync(new URL('../src/main/updates/gh.ts', import.meta.url), 'utf8')
    expect(src).toMatch(/spawn\(exe, args, \{[^}]*windowsHide: true/)
  })
})
