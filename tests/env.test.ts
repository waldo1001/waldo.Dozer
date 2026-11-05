import { describe, expect, it } from 'vitest'
import { SCRUBBED_ENV_NAMES, assertScrubbed, buildSessionEnv, sessionSettingsOverride } from '../src/main/profiles/env'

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
  const env = buildSessionEnv({ base, configDir: '/Users/t/.claunes/profiles/a/claude' })

  it('sets the profile config dir', () => {
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/Users/t/.claunes/profiles/a/claude')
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
