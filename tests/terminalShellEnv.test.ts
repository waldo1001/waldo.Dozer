import { mkdirSync, mkdtempSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { assertNotSourceDir } from '../src/main/sessions/manager'
import { buildShellEnv, pickShell, shellArgs } from '../src/main/terminal/shellEnv'
import { paths } from '../src/main/platform/paths'

const INIT = '/fixture/home/terminal/init'
const BASE = { HOME: '/h', USER: 'u', SHELL: '/bin/zsh', PATH: '/usr/bin', ANTHROPIC_API_KEY: 'sk-leak', CLAUDE_CODE_X: '1', CLAUDE_CONFIG_DIR: '/x' }
const SOURCE_MESSAGE = 'Claunes does not run sessions on ~/.claude: it is the setup source for your profiles, not an account.'

describe('buildShellEnv (T1)', () => {
  it('scrubs credentials, sets the account dir and the terminal names, ZDOTDIR only for zsh', () => {
    const env = buildShellEnv({ base: BASE, configDir: '/fixture/acc/claude', initDir: INIT, shellName: 'zsh' })
    expect(env['ANTHROPIC_API_KEY']).toBeUndefined()
    expect(env['CLAUDE_CODE_X']).toBeUndefined()
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/fixture/acc/claude')
    expect(env['CLAUNES_CONFIG_DIR']).toBe('/fixture/acc/claude')
    expect(env['TERM']).toBe('xterm-256color')
    expect(env['COLORTERM']).toBe('truecolor')
    expect(env['TERM_PROGRAM']).toBe('ClaunesAgents')
    expect(env['CLAUNES_TERMINAL']).toBe('1')
    expect(env['CLAUNES_AGENTS_SESSION']).toBe('1')
    expect(env['ZDOTDIR']).toBe(`${INIT}/zsh`)
    expect(env['LANG']).toBe('en_US.UTF-8')
    expect(buildShellEnv({ base: BASE, configDir: '/fixture/acc/claude', initDir: INIT, shellName: 'bash' })['ZDOTDIR']).toBeUndefined()
  })

  it('keeps the LANG of the base and adds no other name', () => {
    const env = buildShellEnv({ base: { ...BASE, LANG: 'nl_BE.UTF-8' }, configDir: '/c', initDir: INIT, shellName: 'bash', loginShellPath: '/opt/bin:/usr/bin' })
    expect(env['LANG']).toBe('nl_BE.UTF-8')
    expect(env['PATH']).toBe('/opt/bin:/usr/bin')
    expect(Object.keys(env).sort()).toEqual(
      ['CLAUDE_CONFIG_DIR', 'CLAUNES_AGENTS_APP', 'CLAUNES_AGENTS_SESSION', 'CLAUNES_CONFIG_DIR', 'CLAUNES_TERMINAL', 'COLORTERM', 'HOME', 'LANG', 'PATH', 'SHELL', 'TERM', 'TERM_PROGRAM', 'USER'].sort()
    )
  })
})

describe('buildShellEnv refuses ~/.claude (T2)', () => {
  const oldHome = process.env['HOME']
  const oldProfile = process.env['USERPROFILE'] // os.homedir() reads USERPROFILE on Windows
  afterEach(() => {
    process.env['HOME'] = oldHome
    if (oldProfile === undefined) delete process.env['USERPROFILE']
    else process.env['USERPROFILE'] = oldProfile
  })

  it('refuses it, a folder inside it and a symlink to it, with the manager message', () => {
    const home = mkdtempSync(join(tmpdir(), 'claunes-home-'))
    process.env['HOME'] = home
    process.env['USERPROFILE'] = home
    const source = paths.defaultClaudeDir()
    expect(source).toBe(join(home, '.claude'))
    mkdirSync(join(source, 'sub'), { recursive: true })
    const other = mkdtempSync(join(tmpdir(), 'claunes-links-'))
    symlinkSync(source, join(other, 'link'))
    for (const dir of [source, join(source, 'sub'), join(other, 'link')]) {
      expect(() => buildShellEnv({ base: BASE, configDir: dir, initDir: INIT, shellName: 'zsh' })).toThrow(SOURCE_MESSAGE)
    }
    expect(() => assertNotSourceDir(source)).toThrow(SOURCE_MESSAGE)
  })
})

describe('pickShell and shellArgs (T3, T4)', () => {
  // zsh and bash by absolute path are POSIX; Windows starts PowerShell instead (slice 116).
  it.skipIf(process.platform === 'win32')('takes the user shell when it is an executable zsh or bash, else /bin/zsh', () => {
    expect(pickShell('/bin/zsh')).toEqual({ path: '/bin/zsh', name: 'zsh' })
    expect(pickShell('/bin/bash')).toEqual({ path: '/bin/bash', name: 'bash' })
    for (const other of ['/opt/homebrew/bin/fish', undefined, 'zsh', '/bin/sh']) {
      expect(pickShell(other, () => true)).toEqual({ path: '/bin/zsh', name: 'zsh' })
    }
    expect(pickShell('/usr/local/bin/zsh', () => false)).toEqual({ path: '/bin/zsh', name: 'zsh' })
    expect(pickShell('/usr/local/bin/zsh', () => true)).toEqual({ path: '/usr/local/bin/zsh', name: 'zsh' })
  })

  it('zsh is a login shell, bash reads the Claunes rc file', () => {
    expect(shellArgs('zsh', '/d')).toEqual(['-l'])
    expect(shellArgs('bash', '/d')).toEqual(['--rcfile', '/d/bash/bashrc', '-i'])
  })
})
