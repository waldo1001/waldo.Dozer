import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assertCodexHome, assertCodexScrubbed, buildCodexEnv } from '../src/main/codex/env'

let tmp: string
let home: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'claunes-codexenv-'))
  home = join(tmp, 'h')
  mkdirSync(join(home, '.codex', 'x'), { recursive: true })
  mkdirSync(join(home, '.claude', 'y'), { recursive: true })
  mkdirSync(join(home, '.claunes', 'accounts', 'a', 'codex'), { recursive: true })
  mkdirSync(join(home, '.codex2'), { recursive: true })
})
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

describe('buildCodexEnv', () => {
  const base = {
    HOME: '/Users/x',
    PATH: '/usr/bin',
    LANG: 'en_US.UTF-8',
    FOO: 'bar',
    OPENAI_API_KEY: 'sk-1',
    CODEX_API_KEY: 'ck-1',
    ANTHROPIC_API_KEY: 'sk-ant',
    CLAUDE_CONFIG_DIR: '/x/claude'
  }

  it('keeps the basics, sets CODEX_HOME and the markers, and nothing else', () => {
    const codexHome = join(home, '.claunes', 'accounts', 'a', 'codex')
    const env = buildCodexEnv({ base, codexHome, appBundlePath: '/A.app', homes: [home] })
    expect(env).toEqual({
      HOME: '/Users/x',
      PATH: '/usr/bin',
      LANG: 'en_US.UTF-8',
      CODEX_HOME: codexHome,
      CLAUNES_AGENTS_SESSION: '1',
      CLAUNES_AGENTS_APP: '/A.app'
    })
  })

  it('prefers the login shell PATH', () => {
    const codexHome = join(home, '.claunes', 'accounts', 'a', 'codex')
    const env = buildCodexEnv({ base, codexHome, loginShellPath: '/opt/bin', appBundlePath: '/A.app', homes: [home] })
    expect(env['PATH']).toBe('/opt/bin')
  })

  it('refuses ~/.codex and builds nothing', () => {
    expect(() => buildCodexEnv({ base, codexHome: join(home, '.codex'), appBundlePath: '/A.app', homes: [home] })).toThrow(
      /Refusing to run Codex on/
    )
  })
})

describe('assertCodexScrubbed', () => {
  it.each([
    'CODEX_API_KEY',
    'CODEX_ACCESS_TOKEN',
    'CODEX_SQLITE_HOME',
    'CODEX_MANAGED_BY_NPM',
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'ANTHROPIC_API_KEY',
    'CLAUDE_CONFIG_DIR',
    'CLAUDECODE',
    'RUST_LOG'
  ])('throws for %s, naming it', (key) => {
    expect(() => assertCodexScrubbed({ CODEX_HOME: '/c', [key]: 'v' })).toThrow(`Refusing to start Codex with ${key} in its environment`)
  })

  it('needs a CODEX_HOME', () => {
    expect(() => assertCodexScrubbed({ HOME: '/h' })).toThrow('Refusing to start Codex without CODEX_HOME')
    expect(() => assertCodexScrubbed({ CODEX_HOME: '' })).toThrow('Refusing to start Codex without CODEX_HOME')
  })

  it('accepts the allowed set', () => {
    const env = { CODEX_HOME: '/c', HOME: '/h', PATH: '/p', CLAUNES_AGENTS_SESSION: '1', CLAUNES_AGENTS_APP: '/A.app' }
    expect(assertCodexScrubbed(env)).toBe(env)
  })
})

describe('assertCodexHome', () => {
  it.each(['.codex', '.codex/x', '', '.CODEX', '.claude/y'])('refuses <home>/%s', (sub) => {
    expect(() => assertCodexHome(join(home, sub), [home])).toThrow(/is not a Claunes Codex home/)
  })

  it('refuses the filesystem root, which contains every home', () => {
    expect(() => assertCodexHome('/', [home])).toThrow(/is not a Claunes Codex home/)
  })

  it('accepts a Claunes account folder and a sibling with a similar name', () => {
    expect(() => assertCodexHome(join(home, '.claunes', 'accounts', 'a', 'codex'), [home])).not.toThrow()
    expect(() => assertCodexHome(join(home, '.codex2'), [home])).not.toThrow()
  })

  it('refuses a symlink to ~/.codex', () => {
    const link = join(tmp, 'link')
    symlinkSync(join(home, '.codex'), link)
    expect(() => assertCodexHome(link, [home])).toThrow(/is not a Claunes Codex home/)
  })
})
