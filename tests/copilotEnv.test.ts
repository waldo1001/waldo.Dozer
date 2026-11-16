import { mkdirSync, mkdtempSync, readdirSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { COPILOT_FIXED_ENV, assertCopilotHome, assertCopilotScrubbed, buildCopilotEnv } from '../src/main/copilot/env'

let tmp: string
let copilotHome: string
let cacheHome: string
let homes: string[]

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'claunes-copilot-env-'))
  copilotHome = join(tmp, 'copilot')
  cacheHome = join(tmp, 'cache')
  mkdirSync(copilotHome)
  mkdirSync(cacheHome)
  homes = [join(tmp, 'h')]
  mkdirSync(join(tmp, 'h', '.copilot'), { recursive: true })
})

const base = {
  HOME: '/Users/x',
  PATH: '/usr/bin',
  LANG: 'en_US.UTF-8',
  FOO: 'bar',
  GH_TOKEN: 't',
  GITHUB_TOKEN: 't',
  COPILOT_GITHUB_TOKEN: 't',
  OPENAI_API_KEY: 'k',
  ANTHROPIC_API_KEY: 'k',
  CLAUDE_CONFIG_DIR: '/c'
}

describe('buildCopilotEnv (slice 69a, B2)', () => {
  it('keeps the base names, sets the fixed values and drops every credential', () => {
    const env = buildCopilotEnv({ base, copilotHome, cacheHome, homes, appBundlePath: '/A.app' })
    expect(env['HOME']).toBe('/Users/x')
    expect(env['PATH']).toBe('/usr/bin')
    expect(env['LANG']).toBe('en_US.UTF-8')
    expect(env['COPILOT_HOME']).toBe(copilotHome)
    expect(env['COPILOT_CACHE_HOME']).toBe(cacheHome)
    expect(env['GH_CONFIG_DIR']).toBe(join(copilotHome, '.no-gh'))
    expect(env['XDG_STATE_HOME']).toBe(join(copilotHome, '.state'))
    expect(COPILOT_FIXED_ENV).toEqual({
      COPILOT_TELEMETRY_DISABLED: 'true',
      COPILOT_DISABLE_KEYTAR: '1',
      COPILOT_DISABLE_LOGIN_SHELL_ENV: '1',
      COPILOT_AUTO_UPDATE: 'false',
      GH_PROMPT_DISABLED: '1'
    })
    for (const [key, value] of Object.entries(COPILOT_FIXED_ENV)) expect(env[key]).toBe(value)
    expect(env['CLAUNES_AGENTS_SESSION']).toBe('1')
    expect(env['CLAUNES_AGENTS_APP']).toBe('/A.app')
    for (const gone of ['FOO', 'GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_GITHUB_TOKEN', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'CLAUDE_CONFIG_DIR'])
      expect(env).not.toHaveProperty(gone)
  })

  it('never copies XDG_STATE_HOME from the base: it always points into the Copilot home (decision 724)', () => {
    const env = buildCopilotEnv({ base: { ...base, XDG_STATE_HOME: '/Users/x/.local/state' }, copilotHome, cacheHome, homes })
    expect(env['XDG_STATE_HOME']).toBe(join(copilotHome, '.state'))
  })

  it('prefers the login shell PATH and creates no folder', () => {
    const before = readdirSync(tmp).sort()
    const insideBefore = readdirSync(copilotHome)
    const env = buildCopilotEnv({ base, copilotHome, cacheHome, homes, loginShellPath: '/opt/bin:/usr/bin' })
    expect(env['PATH']).toBe('/opt/bin:/usr/bin')
    expect(readdirSync(tmp).sort()).toEqual(before)
    expect(readdirSync(copilotHome)).toEqual(insideBefore)
    expect(readdirSync(copilotHome)).not.toContain('.no-gh')
    expect(readdirSync(copilotHome)).not.toContain('.state')
  })

  it('refuses a cache home inside the real Copilot cache', () => {
    expect(() => buildCopilotEnv({ base, copilotHome, cacheHome: join(tmp, 'h', 'Library', 'Caches', 'copilot'), homes })).toThrow(/Refusing to run Copilot on/)
  })
})

describe('assertCopilotScrubbed', () => {
  const good = (): Record<string, string> => buildCopilotEnv({ base, copilotHome, cacheHome, homes, appBundlePath: '/A.app' })

  it.each([
    'COPILOT_GITHUB_TOKEN',
    'COPILOT_API_URL',
    'COPILOT_OFFLINE',
    'COPILOT_CLI_PATH',
    'GH_TOKEN',
    'GH_HOST',
    'GH_ENTERPRISE_TOKEN',
    'GITHUB_TOKEN',
    'GITHUB_COPILOT_API_TOKEN',
    'CODEX_HOME',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'CLAUDE_CONFIG_DIR',
    'CLAUDECODE',
    'NODE_OPTIONS'
  ])('throws, naming the key, for %s', (key) => {
    expect(() => assertCopilotScrubbed({ ...good(), [key]: 'x' })).toThrow(`Refusing to start Copilot with ${key} in its environment`)
  })

  it('throws for a fixed switch with another value and for a missing COPILOT_HOME, and accepts the builder result', () => {
    expect(() => assertCopilotScrubbed({ ...good(), COPILOT_DISABLE_KEYTAR: '0' })).toThrow('Refusing to start Copilot with COPILOT_DISABLE_KEYTAR=0')
    const noHome = good()
    delete noHome['COPILOT_HOME']
    expect(() => assertCopilotScrubbed(noHome)).toThrow('Refusing to start Copilot without COPILOT_HOME')
    expect(() => assertCopilotScrubbed({ ...good(), COPILOT_HOME: '' })).toThrow('Refusing to start Copilot without COPILOT_HOME')
    const env = good()
    expect(assertCopilotScrubbed(env)).toBe(env)
  })
})

describe('assertCopilotHome', () => {
  const h = (...p: string[]): string => join(tmp, 'h', ...p)

  it('refuses the vendor folders, around and inside, and accepts the neighbours', () => {
    for (const bad of [h('.copilot'), h('.copilot', 'x'), h(), h('.COPILOT'), h('.config', 'gh'), h('Library', 'Caches', 'copilot', 'pkg'), h('.codex', 'y'), h('.claude', 'y')])
      expect(() => assertCopilotHome(bad, homes), bad).toThrow(/Refusing to run Copilot on .*is not a Claunes Copilot folder/)
    for (const ok of [h('.claunes', 'accounts', 'a', 'copilot'), h('.claunes', 'copilot-cache'), h('.copilot2')])
      expect(() => assertCopilotHome(ok, homes), ok).not.toThrow()
  })

  it('follows a symlink into ~/.copilot', () => {
    const link = join(tmp, 'link')
    symlinkSync(h('.copilot'), link)
    expect(() => assertCopilotHome(link, homes)).toThrow(/Refusing to run Copilot on/)
  })
})
