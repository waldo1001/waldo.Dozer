import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { COPILOT_GH_STUB, COPILOT_TERMINAL_CLAUDE_DIR } from '../src/main/copilot/env'
import { paths } from '../src/main/platform/paths'
import { buildShellEnv } from '../src/main/terminal/shellEnv'
import { shellInitFiles, writeShellInit } from '../src/main/terminal/shellInit'

// Slice 74b, B11.3 (P7, decisions 697 and 753): the Terminal tab of a Copilot session. Temp folders only; no Copilot runtime, no login.
let home: string
let configDir: string
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-copilot-terminal-')))
  configDir = paths.accountCopilotHome('k1', { CLAUNES_HOME: home })
  mkdirSync(configDir, { recursive: true })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const baseEnv = (): NodeJS.ProcessEnv => ({
  CLAUNES_HOME: home,
  HOME: join(home, 'user-home'),
  USER: 'tester',
  SHELL: '/bin/zsh',
  PATH: '/usr/bin:/bin',
  GH_TOKEN: 'leak-gh',
  GITHUB_TOKEN: 'leak-github',
  COPILOT_GITHUB_TOKEN: 'leak-copilot',
  ANTHROPIC_API_KEY: 'sk-leak',
  CLAUDE_CONFIG_DIR: '/x'
})
const INIT = (): string => join(home, 'terminal', 'init')

describe('buildShellEnv for a Copilot account', () => {
  it('is the Copilot env: COPILOT_HOME of the account, the gh stand-in first on PATH, no token, no real Claude dir', () => {
    const env = buildShellEnv({ base: baseEnv(), configDir, initDir: INIT(), shellName: 'zsh', provider: 'copilot' })
    const bin = paths.copilotBin({ CLAUNES_HOME: home })
    expect(env['COPILOT_HOME']).toBe(configDir)
    expect(env['COPILOT_CACHE_HOME']).toBe(paths.copilotCacheHome({ CLAUNES_HOME: home }))
    expect(env['PATH']!.split(delimiter)[0]).toBe(bin)
    expect(env['PATH']).toBe(`${bin}${delimiter}/usr/bin:/bin`)
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/dev/null/claunes-copilot-terminal')
    expect(COPILOT_TERMINAL_CLAUDE_DIR).toBe('/dev/null/claunes-copilot-terminal')
    expect(env['CLAUNES_COPILOT_NO_CLAUDE_DIR']).toBe(COPILOT_TERMINAL_CLAUDE_DIR)
    expect(env['CLAUNES_COPILOT_HOME']).toBe(configDir)
    expect(env['CLAUNES_COPILOT_BIN']).toBe(bin)
    expect(env['CLAUNES_CONFIG_DIR']).toBeUndefined() // no Claude account to put back
    for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_GITHUB_TOKEN', 'ANTHROPIC_API_KEY']) expect(env[name]).toBeUndefined()
    expect(env['TERM']).toBe('xterm-256color')
    expect(env['TERM_PROGRAM']).toBe('ClaunesAgents')
    expect(env['CLAUNES_TERMINAL']).toBe('1')
    expect(env['ZDOTDIR']).toBe(`${INIT()}/zsh`)
  })

  it('makes the stand-in before it puts it on the PATH, and bash gets no ZDOTDIR', () => {
    const env = buildShellEnv({ base: baseEnv(), configDir, initDir: INIT(), shellName: 'bash', provider: 'copilot' })
    expect(readFileSync(join(paths.copilotBin({ CLAUNES_HOME: home }), 'gh'), 'utf8')).toBe(COPILOT_GH_STUB)
    expect(env['ZDOTDIR']).toBeUndefined()
  })

  it('refuses a Copilot folder that is a real login home, and ~/.claude', () => {
    const oldHome = process.env['HOME']
    const oldProfile = process.env['USERPROFILE'] // os.homedir() reads USERPROFILE on Windows
    process.env['HOME'] = home
    process.env['USERPROFILE'] = home
    try {
      mkdirSync(join(home, '.copilot'), { recursive: true })
      expect(() => buildShellEnv({ base: baseEnv(), configDir: join(home, '.copilot'), initDir: INIT(), shellName: 'zsh', provider: 'copilot' })).toThrow('is not a Claunes Copilot folder')
      mkdirSync(join(home, '.claude'), { recursive: true })
      expect(() => buildShellEnv({ base: baseEnv(), configDir: join(home, '.claude'), initDir: INIT(), shellName: 'zsh', provider: 'copilot' })).toThrow()
    } finally {
      process.env['HOME'] = oldHome
      if (oldProfile === undefined) delete process.env['USERPROFILE']
      else process.env['USERPROFILE'] = oldProfile
    }
  })

  it('a Claude or a Codex terminal is as before: no Copilot name', () => {
    const claude = buildShellEnv({ base: baseEnv(), configDir: '/fixture/acc/claude', initDir: INIT(), shellName: 'zsh' })
    expect(Object.keys(claude).filter((k) => k.includes('COPILOT'))).toEqual([])
    const codexHome = join(home, 'codex')
    mkdirSync(codexHome, { recursive: true })
    const codex = buildShellEnv({ base: baseEnv(), configDir: codexHome, initDir: INIT(), shellName: 'zsh', provider: 'codex' })
    expect(Object.keys(codex).filter((k) => k.includes('COPILOT'))).toEqual([])
    expect(codex['CLAUDE_CONFIG_DIR']).toBe('/dev/null/claunes-codex-terminal')
  })
})

describe('the shell init files', () => {
  const files = shellInitFiles()
  const MESSAGE = 'This terminal belongs to a Copilot session; claude does not run here.'

  it('both shells block `claude` with the Copilot message and keep COPILOT_HOME and the stand-in folder', () => {
    for (const file of ['zsh/.zshrc', 'bash/bashrc']) {
      const text = files[file]!
      expect(text).toContain(MESSAGE)
      expect(text).toContain('function claude {')
      expect(text).toContain('export COPILOT_HOME="$CLAUNES_COPILOT_HOME"')
      expect(text).toContain('export CLAUDE_CONFIG_DIR="$CLAUNES_COPILOT_NO_CLAUDE_DIR"')
      expect(text).toMatch(/PATH="\$CLAUNES_COPILOT_BIN:\$PATH"/)
    }
  })

  it('CLAUNES_COPILOT_HOME and CLAUNES_COPILOT_BIN are read-only in both shells', () => {
    expect(files['zsh/.zshenv']).toContain('typeset -rx CLAUNES_COPILOT_HOME')
    expect(files['zsh/.zshenv']).toContain('typeset -rx CLAUNES_COPILOT_BIN')
    expect(files['bash/bashrc']).toContain('readonly CLAUNES_COPILOT_HOME')
    expect(files['bash/bashrc']).toContain('readonly CLAUNES_COPILOT_BIN')
  })

  it('holds no account path and the init files stay free of /dev/null', () => {
    for (const content of Object.values(files)) {
      expect(content).not.toMatch(/\/accounts\//)
      expect(content).not.toContain('/dev/null')
    }
  })
})

const zsh = '/bin/zsh'
describe.skipIf(!existsSync(zsh))('a real zsh in a Copilot terminal', () => {
  function run(userRc: string, script: string): string {
    const env = buildShellEnv({ base: { ...baseEnv(), SHELL: zsh }, configDir, initDir: INIT(), shellName: 'zsh', provider: 'copilot' })
    const userHome = join(home, 'user-home')
    mkdirSync(userHome, { recursive: true })
    writeFileSync(join(userHome, '.zshrc'), userRc)
    writeShellInit(INIT())
    return execFileSync(zsh, ['-i', '-c', script], { env: { ...env, HOME: userHome }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  }

  it('an rc file that moves PATH, sets a token and points COPILOT_HOME elsewhere is undone; gh is the stand-in; claude is blocked', () => {
    const out = run(
      'export PATH="/usr/local/fake:$PATH"\nexport GH_TOKEN=leak\nexport COPILOT_HOME=/tmp/not-the-account\nexport CLAUDE_CONFIG_DIR=/tmp/other\n',
      'echo "path=${PATH%%:*}"; echo "token=[$GH_TOKEN]"; echo "home=$COPILOT_HOME"; echo "claude=$CLAUDE_CONFIG_DIR"; command -v gh; claude 2>&1; echo "status=$?"'
    )
    expect(out).toContain(`path=${paths.copilotBin({ CLAUNES_HOME: home })}`)
    expect(out).toContain('token=[]')
    expect(out).toContain(`home=${configDir}`)
    expect(out).toContain('claude=/dev/null/claunes-copilot-terminal')
    expect(out).toContain(`${join(paths.copilotBin({ CLAUNES_HOME: home }), 'gh')}`)
    expect(out).toContain('This terminal belongs to a Copilot session; claude does not run here.')
  })
})
