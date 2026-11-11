import { describe, expect, it } from 'vitest'
import { argvExposure, secretsInArgv } from '../src/main/setups/argv'
import { withChrome } from '../src/main/sessions/chrome'

// Slice 63a, B1: `--chrome` is merged into `extraArgs` next to `mcp-config`; no secret is in it (decision 80).
describe('withChrome and the argv (B1)', () => {
  it('keeps --mcp-config and its path and adds --chrome exactly once', () => {
    const argv = argvExposure({ extraArgs: withChrome({ 'mcp-config': '/tmp/run/x.json' }) })
    expect(argv).toContain('--mcp-config')
    expect(argv).toContain('/tmp/run/x.json')
    expect(argv).toContain('--chrome')
    expect(argv.filter((a) => a === '--chrome')).toHaveLength(1)
  })

  it('withChrome(undefined) is { chrome: null } and its argv is exactly --chrome', () => {
    expect(withChrome(undefined)).toEqual({ chrome: null })
    expect(argvExposure({ extraArgs: withChrome(undefined) })).toEqual(['--chrome'])
  })

  it('keeps the order of the existing keys and does not change its input', () => {
    const input = { 'mcp-config': '/p', other: 'x' }
    expect(Object.keys(withChrome(input))).toEqual(['mcp-config', 'other', 'chrome'])
    expect(input).toEqual({ 'mcp-config': '/p', other: 'x' })
  })

  it('puts no secret on the command line', () => {
    expect(secretsInArgv({ extraArgs: withChrome({ 'mcp-config': '/p' }) }, ['FAKE'])).toEqual([])
  })
})
