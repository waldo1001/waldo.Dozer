import { describe, expect, it } from 'vitest'
import { normalizeOrigin } from '../src/shared/gitOrigin'

describe('normalizeOrigin (slice 134a, P7)', () => {
  it('G1 an scp-style URL becomes host/path, lowercase, without .git', () => {
    expect(normalizeOrigin('git@github.com:waldo1001/X.git')).toBe('github.com/waldo1001/x')
  })

  it('G2 an https URL loses user, password, port and a trailing slash, and is lowercased', () => {
    expect(normalizeOrigin('https://user:tok@GitHub.com:443/Waldo1001/X/')).toBe('github.com/waldo1001/x')
  })

  it('G3 an ssh URL loses user and port and .git', () => {
    expect(normalizeOrigin('ssh://git@github.com:22/waldo1001/x.git')).toBe('github.com/waldo1001/x')
  })

  it('G4 a local path, a file URL, an empty string, null and a Windows path are null', () => {
    expect(normalizeOrigin('/Users/w/repo')).toBeNull()
    expect(normalizeOrigin('file:///x')).toBeNull()
    expect(normalizeOrigin('')).toBeNull()
    expect(normalizeOrigin(null)).toBeNull()
    expect(normalizeOrigin('C:\\x')).toBeNull()
  })

  it('G5 a malformed URL and an empty path are null, never a throw', () => {
    expect(normalizeOrigin('https://')).toBeNull()
    expect(normalizeOrigin('https://github.com/')).toBeNull()
    expect(normalizeOrigin('   ')).toBeNull()
  })
})
