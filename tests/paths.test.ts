import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dozerHome, paths } from '../src/main/platform/paths'

describe('paths', () => {
  it('honours DOZER_HOME so tests never touch the real folder', () => {
    expect(dozerHome({ DOZER_HOME: '/tmp/x' })).toBe('/tmp/x')
    expect(paths.profileConfigDir('p1', { DOZER_HOME: '/tmp/x' })).toBe(join('/tmp/x', 'profiles', 'p1', 'claude'))
    expect(paths.database({ DOZER_HOME: '/tmp/x' })).toBe(join('/tmp/x', 'dozer.db'))
  })
  it('defaults to ~/.dozer', () => {
    expect(dozerHome({})).toMatch(/[\\/]\.dozer$/)
  })
})
