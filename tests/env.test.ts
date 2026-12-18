import { describe, expect, it } from 'vitest'
import { SCRUBBED_ENV_NAMES, SESSION_MARKER_APP, SESSION_MARKER_ENV, appBundleOf, assertScrubbed, buildSessionEnv, sessionSettingsOverride } from '../src/main/profiles/env'

const base: NodeJS.ProcessEnv = {
  HOME: '/Users/t',
  USER: 't',
  PATH: '/usr/bin',
  SHELL: '/bin/zsh',
  ANTHROPIC_API_KEY: 'sk-ant-secret',
  ANTHROPIC_AUTH_TOKEN: 'tok',
  CLAUDE_CODE_OAUTH_TOKEN: 'oauth',
  ANTHROPIC_PROFILE: 'p',
  CLAUDE_CODE_USE_BEDROCK: '1',
  CLAUDECODE: '1',
  CLAUDE_CODE_ENTRYPOINT: 'cli',
  CLAUDE_CONFIG_DIR: '/elsewhere',
  SOME_RANDOM_VAR: 'x'
}

describe('buildSessionEnv', () => {
  const env = buildSessionEnv({ base, configDir: '/Users/t/.dozer/profiles/a/claude' })

  it('sets the profile config dir', () => {
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/Users/t/.dozer/profiles/a/claude')
  })
  it('drops every credential and provider selector', () => {
    for (const name of SCRUBBED_ENV_NAMES) expect(env).not.toHaveProperty(name)
  })
  it('drops markers of a parent Claude Code process', () => {
    expect(env).not.toHaveProperty('CLAUDECODE')
    expect(env).not.toHaveProperty('CLAUDE_CODE_ENTRYPOINT')
  })
  it('keeps only the allow-listed basics', () => {
    expect(env).toMatchObject({ HOME: '/Users/t', USER: 't', PATH: '/usr/bin', SHELL: '/bin/zsh' })
    expect(env).not.toHaveProperty('SOME_RANDOM_VAR')
  })
  it('sets the memory switch of decision 63 only on request, and never takes it from the parent', () => {
    expect(buildSessionEnv({ base, configDir: '/c' })).not.toHaveProperty('CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD')
    expect(buildSessionEnv({ base: { ...base, CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' }, configDir: '/c' })).not.toHaveProperty('CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD')
    expect(buildSessionEnv({ base, configDir: '/c', memoryFromAdditionalDirectories: true })['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD']).toBe('1')
  })
  it('marks every session as started by Dozer, with the absolute path of the running app bundle', () => {
    const marked = buildSessionEnv({ base, configDir: '/c', appBundlePath: '/Users/t/builds/20261105-101500/mac-arm64/Dozer.app' })
    expect(marked['DOZER_SESSION']).toBe('1')
    expect(marked['DOZER_APP']).toBe('/Users/t/builds/20261105-101500/mac-arm64/Dozer.app')
    expect(SESSION_MARKER_ENV).toBe('DOZER_SESSION')
    expect(SESSION_MARKER_APP).toBe('DOZER_APP')
  })
  it('derives the bundle from the running executable when none is given, and never takes the markers from the parent', () => {
    const stale = buildSessionEnv({ base: { ...base, DOZER_SESSION: '0', DOZER_APP: '/stale/Old.app' }, configDir: '/c' })
    expect(stale['DOZER_SESSION']).toBe('1')
    expect(stale['DOZER_APP']).toBe(appBundleOf(process.execPath))
    expect(stale['DOZER_APP']).not.toBe('/stale/Old.app')
  })
  it('prefers the login shell PATH', () => {
    expect(buildSessionEnv({ base, configDir: '/c', loginShellPath: '/opt/homebrew/bin:/usr/bin' })['PATH']).toBe('/opt/homebrew/bin:/usr/bin')
  })
})

describe('assertScrubbed', () => {
  it('throws when a credential is present', () => {
    expect(() => assertScrubbed({ ANTHROPIC_API_KEY: 'x' })).toThrow(/ANTHROPIC_API_KEY/)
    expect(() => assertScrubbed({ CLAUDE_CODE_OAUTH_TOKEN: 'x' })).toThrow(/CLAUDE_CODE_OAUTH_TOKEN/)
  })
  it('allows exactly the memory switch among CLAUDE_CODE_ variables', () => {
    expect(() => assertScrubbed({ CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' })).not.toThrow()
    expect(() => assertScrubbed({ CLAUDE_CODE_ADDITIONAL_DIRECTORIES: '1' })).toThrow(/CLAUDE_CODE_ADDITIONAL_DIRECTORIES/)
    expect(() => assertScrubbed({ CLAUDE_CODE_ENTRYPOINT: 'cli' })).toThrow()
  })
  it('lets the two Dozer markers pass', () => {
    expect(() => assertScrubbed({ DOZER_SESSION: '1', DOZER_APP: '/Applications/Dozer.app' })).not.toThrow()
  })
  it('accepts a clean env with the config dir', () => {
    expect(assertScrubbed({ HOME: '/h', CLAUDE_CONFIG_DIR: '/c' })).toEqual({ HOME: '/h', CLAUDE_CONFIG_DIR: '/c' })
  })
})

describe('sessionSettingsOverride', () => {
  it('silences telemetry for a profile with it off (decision 39)', () => {
    expect(sessionSettingsOverride({ telemetryEnabled: false })).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
  })
  it('passes nothing when telemetry is on', () => {
    expect(sessionSettingsOverride({ telemetryEnabled: true })).toBeUndefined()
  })
})

describe('appBundleOf', () => {
  it('cuts the executable path back to the .app bundle', () => {
    expect(appBundleOf('/Users/t/dist-next/mac-arm64/Dozer.app/Contents/MacOS/Dozer', 'darwin')).toBe('/Users/t/dist-next/mac-arm64/Dozer.app')
  })
  it('takes the outermost bundle, not a helper app inside it', () => {
    expect(appBundleOf('/A/Dozer.app/Contents/Frameworks/Dozer Helper.app/Contents/MacOS/Dozer Helper', 'darwin')).toBe('/A/Dozer.app')
  })
  it('falls back to the executable path itself outside a bundle', () => {
    expect(appBundleOf('/usr/local/bin/node', 'darwin')).toBe('/usr/local/bin/node')
  })
})

// Slice 190e (rule 4): a session never sees a variable of the old name. Lines that spell one end in `// old name`.
describe('the old variables (slice 190e)', () => {
  it('buildSessionEnv keeps no DOZER_ variable of the app that started it', () => {
    const dirty = { ...base, CLAUNES_HOME: '/x', CLAUNES_TEST_COPY: '1', CLAUNES_FAKE_SDK: '1', CLAUNES_AGENTS_SESSION: '1', CLAUNES_AGENTS_APP: '/old.app' } // old name
    const env = buildSessionEnv({ base: dirty, configDir: '/c' })
    expect(Object.keys(env).filter((key) => key.startsWith('CLAUNES_'))).toEqual([]) // old name
    expect(env['DOZER_SESSION']).toBe('1')
  })

  it('assertScrubbed refuses any DOZER_ variable', () => {
    expect(() => assertScrubbed({ CLAUNES_HOME: '/x' })).toThrow(/CLAUNES_HOME/) // old name
    expect(() => assertScrubbed({ CLAUNES_AGENTS_SESSION: '1' })).toThrow(/CLAUNES_AGENTS_SESSION/) // old name
    expect(() => assertScrubbed({ DOZER_SESSION: '1', DOZER_APP: '/x/Dozer.app' })).not.toThrow()
  })
})
