import { describe, expect, it } from 'vitest'
import { LOCAL_COMPACT_ENV, LOCAL_COMPACT_PCT_ENV, LOCAL_ENV_NAMES, compactSettings, localEndpointEnv } from '../src/main/local/env'
import { assertScrubbed, buildSessionEnv } from '../src/main/profiles/env'
import type { LocalEndpoint } from '../src/shared/contracts'

// Slice 186a, B4: the env of a local session, and the guard that keeps every other session free of it.
const local: LocalEndpoint = { baseUrl: 'http://waldomacmini2:11434', model: 'qwen3.8:27b-mlx', token: 'secret-token-1', contextWindow: 131072 }
const base = { HOME: '/Users/t', PATH: '/usr/bin', USER: 't', ANTHROPIC_API_KEY: 'must-go', ANTHROPIC_BASE_URL: 'http://elsewhere', CLAUDE_CODE_OAUTH_TOKEN: 'must-go' }
const input = { base, configDir: '/tmp/claunes-test/accounts/a/claude', appBundlePath: '/Applications/Claunes Agents.app' }

describe('localEndpointEnv', () => {
  it('sets the address, the token and the model in every model name', () => {
    const env = localEndpointEnv(local)
    expect(env['ANTHROPIC_BASE_URL']).toBe('http://waldomacmini2:11434')
    expect(env['ANTHROPIC_AUTH_TOKEN']).toBe('secret-token-1')
    for (const name of ['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_FABLE_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL']) {
      expect(env[name], name).toBe('qwen3.8:27b-mlx')
    }
    expect(env['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC']).toBe('1')
    expect('ANTHROPIC_API_KEY' in env).toBe(false)
  })

  it('names exactly the keys of LOCAL_ENV_NAMES', () => {
    expect(Object.keys(localEndpointEnv(local)).sort()).toEqual([...LOCAL_ENV_NAMES].sort())
  })

  it('sets both compact names from the context window (P-A1 resolution: window at the CLI floor or above, plus a percentage)', () => {
    expect(LOCAL_COMPACT_ENV).toBe('CLAUDE_CODE_AUTO_COMPACT_WINDOW')
    expect(LOCAL_COMPACT_PCT_ENV).toBe('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE')
    const env = localEndpointEnv({ ...local, contextWindow: 65536 })
    expect(env[LOCAL_COMPACT_ENV!]).toBe('100000')
    expect(env[LOCAL_COMPACT_PCT_ENV]).toBe('69')
    expect(LOCAL_ENV_NAMES).toContain(LOCAL_COMPACT_ENV)
    expect(LOCAL_ENV_NAMES).toContain(LOCAL_COMPACT_PCT_ENV)
    expect(localEndpointEnv(local)[LOCAL_COMPACT_ENV!]).toBe('131072')
  })
})

// The CLI (2.1.349, docs/SDK-FACTS.md "Context window on a custom endpoint") compacts once usage reaches
// min(W - 33000, pct / 100 * (W - 20000)) with W = max(window, 100000) and pct 1 to 100 (0 and above 100 are ignored).
const cliThreshold = ({ window, pct }: { window: number; pct: number }): number => Math.min(window - 33000, (pct / 100) * (window - 20000))

describe('compactSettings', () => {
  it.each([
    [65536, { window: 100000, pct: 69 }],
    [100000, { window: 100000, pct: 100 }],
    [200000, { window: 200000, pct: 94 }],
    [4096, { window: 100000, pct: 4 }],
    [2000000, { window: 2000000, pct: 85 }]
  ])('a context window of %i gives %j', (contextWindow, expected) => {
    expect(compactSettings(contextWindow)).toEqual(expected)
  })

  it('the default 65536 compacts clearly below 64K (about 55K), where the window variable alone compacts at 67K', () => {
    expect(Math.round(cliThreshold(compactSettings(65536)))).toBe(55200)
    expect(cliThreshold({ window: 100000, pct: 100 })).toBe(67000)
  })

  it('keeps the percentage an integer in the range the CLI accepts, and compaction at or below 85 percent of the window, for the whole range', () => {
    for (let cw = 4096; cw <= 2000000; cw += cw < 300000 ? 997 : 24989) {
      const s = compactSettings(cw)
      expect(Number.isInteger(s.pct), String(cw)).toBe(true)
      expect(s.pct, String(cw)).toBeGreaterThanOrEqual(1)
      expect(s.pct, String(cw)).toBeLessThanOrEqual(100)
      expect(s.window, String(cw)).toBe(Math.max(cw, 100000))
      expect(cliThreshold(s), String(cw)).toBeLessThanOrEqual(0.85 * cw)
    }
  })
})

describe('buildSessionEnv with a local endpoint', () => {
  it('holds every LOCAL_ENV_NAMES value, no API key, no OAuth token', () => {
    const env = buildSessionEnv({ ...input, local })
    expect(Object.keys(env)).toEqual(expect.arrayContaining([...LOCAL_ENV_NAMES]))
    for (const [name, value] of Object.entries(localEndpointEnv(local))) expect(env[name], name).toBe(value)
    expect('ANTHROPIC_API_KEY' in env).toBe(false)
    expect('CLAUDE_CODE_OAUTH_TOKEN' in env).toBe(false)
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a/claude')
  })

  it('without local it is what it was: no endpoint name at all', () => {
    expect(buildSessionEnv(input)).toEqual({
      HOME: '/Users/t',
      USER: 't',
      PATH: '/usr/bin',
      CLAUDE_CONFIG_DIR: '/tmp/claunes-test/accounts/a/claude',
      CLAUNES_AGENTS_SESSION: '1',
      CLAUNES_AGENTS_APP: '/Applications/Claunes Agents.app'
    })
  })
})

describe('assertScrubbed', () => {
  it('throws on the endpoint names without the local option', () => {
    expect(() => assertScrubbed({ ANTHROPIC_BASE_URL: 'x' })).toThrow('ANTHROPIC_BASE_URL')
    for (const name of LOCAL_ENV_NAMES) {
      if (name.startsWith('CLAUDE_CODE_') || name === 'ANTHROPIC_AUTH_TOKEN' || name === 'ANTHROPIC_BASE_URL') expect(() => assertScrubbed({ [name]: 'x' }), name).toThrow(name)
    }
  })

  it('lets the local names through with { local: true }', () => {
    expect(() => assertScrubbed({ ANTHROPIC_BASE_URL: 'x' }, { local: true })).not.toThrow()
    expect(() => assertScrubbed(localEndpointEnv(local), { local: true })).not.toThrow()
  })

  it('still throws on an API key or an OAuth token with { local: true }', () => {
    expect(() => assertScrubbed({ ANTHROPIC_API_KEY: 'x' }, { local: true })).toThrow('ANTHROPIC_API_KEY')
    expect(() => assertScrubbed({ CLAUDE_CODE_OAUTH_TOKEN: 'x' }, { local: true })).toThrow('CLAUDE_CODE_OAUTH_TOKEN')
    expect(() => assertScrubbed({ CLAUDE_CODE_USE_BEDROCK: '1' }, { local: true })).toThrow('CLAUDE_CODE_USE_BEDROCK')
  })
})
