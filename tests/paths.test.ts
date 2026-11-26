import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { claunesHome, paths } from '../src/main/platform/paths'

describe('paths', () => {
  it('honours CLAUNES_HOME so tests never touch the real folder', () => {
    expect(claunesHome({ CLAUNES_HOME: '/tmp/x' })).toBe('/tmp/x')
    expect(paths.profileConfigDir('p1', { CLAUNES_HOME: '/tmp/x' })).toBe(join('/tmp/x', 'profiles', 'p1', 'claude'))
    expect(paths.database({ CLAUNES_HOME: '/tmp/x' })).toBe(join('/tmp/x', 'claunes.db'))
  })
  it('defaults to ~/.claunes', () => {
    expect(claunesHome({})).toMatch(/[\\/]\.claunes$/)
  })
})
