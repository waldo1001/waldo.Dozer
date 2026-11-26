import { describe, expect, it } from 'vitest'
import { jarOwnerOf, jarPartition, plainChromeUserAgent } from '../src/main/browser/jar'

// Slice 112a, B1.1 and B1.3.

describe('jarPartition (T4)', () => {
  it('a profile and an account get their own persistent partitions', () => {
    expect(jarPartition({ kind: 'profile', id: 'p-1_A' })).toBe('persist:claunes-browser-profile-p-1_A')
    expect(jarPartition({ kind: 'account', id: 'a1' })).toBe('persist:claunes-browser-account-a1')
  })
  it('an id that could climb or break out of the name throws', () => {
    for (const id of ['../x', 'a/b', '', 'a b', 'x'.repeat(65), 'a:b']) {
      expect(() => jarPartition({ kind: 'profile', id })).toThrow('Invalid jar owner.')
      expect(() => jarPartition({ kind: 'account', id })).toThrow('Invalid jar owner.')
    }
  })
  it('64 characters are fine', () => {
    expect(jarPartition({ kind: 'profile', id: 'x'.repeat(64) })).toBe(`persist:claunes-browser-profile-${'x'.repeat(64)}`)
  })
})

const DEFAULT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.80 Electron/45.2.3 Safari/537.36'
const PLAIN = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.80 Safari/537.36'

describe('plainChromeUserAgent (T5)', () => {
  it('removes the Electron token and the app token', () => {
    expect(plainChromeUserAgent(`${DEFAULT} claunes-agents/0.15.3`, 'claunes-agents')).toBe(PLAIN)
    expect(plainChromeUserAgent(DEFAULT.replace('Safari/537.36', 'claunes-agents/0.15.3 Safari/537.36'), 'claunes-agents')).toBe(PLAIN)
  })
  it('leaves a user agent without them as it is', () => {
    expect(plainChromeUserAgent(PLAIN, 'claunes-agents')).toBe(PLAIN)
  })
  it('escapes the app name', () => {
    expect(plainChromeUserAgent(`${DEFAULT} a.b+c/1.0`, 'a.b+c')).toBe(PLAIN)
    expect(plainChromeUserAgent(`${DEFAULT} axb+c/1.0`, 'a.b+c')).toBe(`${PLAIN} axb+c/1.0`)
  })
})

describe('jarOwnerOf (B1.2)', () => {
  it('a chat has the jar of its account, any other session the jar of its profile', () => {
    expect(jarOwnerOf({ profileId: '', accountId: 'a1' }, true)).toEqual({ kind: 'account', id: 'a1' })
    expect(jarOwnerOf({ profileId: 'p1', accountId: 'a1' }, false)).toEqual({ kind: 'profile', id: 'p1' })
    expect(jarOwnerOf({ profileId: 'p1' }, true)).toBeNull()
  })
  it('a chat without an account and a session without a profile have none', () => {
    expect(jarOwnerOf({ profileId: '', accountId: null }, true)).toBeNull()
    expect(jarOwnerOf({ profileId: '' }, true)).toBeNull()
    expect(jarOwnerOf({ profileId: '', accountId: 'a1' }, false)).toBeNull()
  })
})
