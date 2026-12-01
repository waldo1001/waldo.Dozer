import { describe, expect, it, vi } from 'vitest'
import { titleOf } from '../src/renderer/src/diff/DiffApp'

// DiffApp imports the renderer api, which reads window.claunesBridge at load time; the test runs in node.
vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined } }))

describe('titleOf fallback (slice 129)', () => {
  it('names a Windows path by its folder', () => {
    expect(titleOf(undefined, 'C:\\work\\proj')).toBe('Changes — proj')
  })

  it('names a POSIX path by its folder', () => {
    expect(titleOf(undefined, '/Users/w/proj')).toBe('Changes — proj')
  })
})
