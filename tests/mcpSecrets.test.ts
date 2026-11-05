import { describe, expect, it } from 'vitest'
import { looksSecret, serverHasSecrets } from '../src/main/mcp/secrets'

describe('looksSecret', () => {
  it('flags secret-looking keys', () => {
    for (const key of ['GITHUB_TOKEN', 'client_secret', 'API_KEY', 'password', 'Authorization', 'Cookie']) {
      expect(looksSecret(key, 'x'), key).toBe(true)
    }
  })
  it('flags secret-looking values under harmless keys', () => {
    for (const value of ['sk-ant-abc', 'ghp_abc123', 'xoxb-1-2', 'xoxp-1', 'xoxa-1', 'Bearer abc']) {
      expect(looksSecret('SOMETHING', value), value).toBe(true)
    }
  })
  it('does not flag plain settings', () => {
    expect(looksSecret('PATH', '/usr/bin:/bin')).toBe(false)
    expect(looksSecret('LOG_LEVEL', 'debug')).toBe(false)
    expect(looksSecret('PORT', 8080)).toBe(false)
  })
})

describe('serverHasSecrets', () => {
  it('finds a secret in stdio env', () => {
    expect(serverHasSecrets({ command: 'x', env: { PATH: '/bin', NOTION_TOKEN: 'abc' } })).toBe(true)
  })
  it('finds a secret in http headers', () => {
    expect(serverHasSecrets({ type: 'http', url: 'https://x', headers: { Authorization: 'Bearer abc' } })).toBe(true)
  })
  it('finds a secret-looking value in args', () => {
    expect(serverHasSecrets({ command: 'x', args: ['--flag', 'ghp_abc'] })).toBe(true)
  })
  it('is false for a plain PATH env, no env, and non-objects', () => {
    expect(serverHasSecrets({ command: 'x', args: ['--stdio'], env: { PATH: '/usr/bin' } })).toBe(false)
    expect(serverHasSecrets({ command: 'x' })).toBe(false)
    expect(serverHasSecrets(null)).toBe(false)
    expect(serverHasSecrets('x')).toBe(false)
  })
})
