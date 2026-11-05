import { describe, expect, it } from 'vitest'
import { computeDrift } from '../src/main/mcp/drift'

describe('computeDrift', () => {
  const sources = [
    { id: 'a', servers: { git: { command: 'git' }, zeta: { command: 'z' } } },
    { id: 'b', servers: { git: { command: 'git' } } },
    { id: 'terminal', servers: { git: { command: 'git' }, notion: { command: 'n', env: { NOTION_TOKEN: 'abc' } }, zeta: { command: 'z' } } }
  ]

  it('lists where each server is present and missing, sorted by name', () => {
    expect(computeDrift(sources)).toEqual([
      { name: 'git', presentIn: ['a', 'b', 'terminal'], missingIn: [], hasSecrets: false },
      { name: 'notion', presentIn: ['terminal'], missingIn: ['a', 'b'], hasSecrets: true },
      { name: 'zeta', presentIn: ['a', 'terminal'], missingIn: ['b'], hasSecrets: false }
    ])
  })
  it('flags a secret found in any source', () => {
    const drift = computeDrift([
      { id: 'a', servers: { s: { command: 'x' } } },
      { id: 'b', servers: { s: { command: 'x', env: { API_KEY: 'k' } } } }
    ])
    expect(drift[0]?.hasSecrets).toBe(true)
  })
  it('handles empty sources and no sources', () => {
    expect(computeDrift([])).toEqual([])
    expect(computeDrift([{ id: 'a', servers: {} }, { id: 'b', servers: {} }])).toEqual([])
  })
  it('lists a server that exists nowhere else as missing in the empty source', () => {
    expect(computeDrift([{ id: 'a', servers: { x: {} } }, { id: 'b', servers: {} }])).toEqual([
      { name: 'x', presentIn: ['a'], missingIn: ['b'], hasSecrets: false }
    ])
  })
  it('never puts server values in the result', () => {
    expect(JSON.stringify(computeDrift(sources))).not.toContain('abc')
  })
})
