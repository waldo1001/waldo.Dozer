import { describe, expect, it } from 'vitest'
import type { UpdateStatus } from '../src/shared/contracts'
import { keepLine, sidebarLine, updateLineText } from '../src/renderer/src/updates/updateText'

const TZ = 'Europe/Brussels'
const cur = '0.7.2'

describe('updateLineText (slice 50 B17)', () => {
  const line = (status: UpdateStatus): string | null => updateLineText(status, TZ, false)
  it('idle with checkedAt: Up to date, 24 h local time', () => {
    expect(line({ kind: 'idle', current: cur, checkedAt: '2026-11-07T13:32:00Z' })).toBe('Up to date · checked 14:32')
  })
  it('idle checkedAt after midnight reads 00:05, not 24:05', () => {
    expect(line({ kind: 'idle', current: cur, checkedAt: '2026-11-06T23:05:00Z' })).toBe('Up to date · checked 00:05')
  })
  it('idle without checkedAt: nothing', () => {
    expect(line({ kind: 'idle', current: cur, checkedAt: null })).toBeNull()
  })
  it('checking: no line of its own (the card keeps the previous one)', () => {
    expect(line({ kind: 'checking', current: cur })).toBeNull()
  })
  it('downloading', () => {
    expect(line({ kind: 'downloading', current: cur, version: '0.7.3' })).toBe('Downloading 0.7.3…')
  })
  it('ready', () => {
    expect(line({ kind: 'ready', current: cur, version: '0.7.3' })).toBe('0.7.3 is ready. It installs when you restart or quit.')
  })
  it('install-failed (slice 193 B6)', () => {
    expect(line({ kind: 'install-failed', current: '0.9.8', version: '0.9.9', step: 'rename' })).toBe('The update to 0.9.9 failed. Your current version still works; Check now tries again.')
  })
  it('unverified', () => {
    expect(line({ kind: 'unverified', current: cur, version: '0.7.3', check: 'SHA-256' })).toBe('0.7.3 could not be verified: SHA-256')
  })
  it('failed', () => {
    expect(line({ kind: 'failed', current: cur, reason: 'HTTP 404: Not Found', checkedAt: '2026-11-07T13:32:00Z' })).toBe('Could not check: HTTP 404: Not Found')
  })
  it('no-gh', () => {
    expect(line({ kind: 'no-gh', current: cur })).toBe('gh is not installed. Install it with Homebrew, then run gh auth login.')
  })
  it('off', () => {
    expect(line({ kind: 'off', current: cur })).toBe('Automatic checks are off.')
  })
  it('unsupported', () => {
    expect(line({ kind: 'unsupported' })).toBe('Updates only for the copy in /Applications.')
  })
})

describe('keepLine (checking keeps the previous line)', () => {
  it('checking returns the previous line; any other kind returns its own', () => {
    expect(keepLine({ kind: 'checking', current: cur }, 'Up to date · checked 14:32', TZ, false)).toBe('Up to date · checked 14:32')
    expect(keepLine({ kind: 'checking', current: cur }, null, TZ, false)).toBeNull()
    expect(keepLine({ kind: 'off', current: cur }, 'old', TZ, false)).toBe('Automatic checks are off.')
    expect(keepLine({ kind: 'idle', current: cur, checkedAt: null }, 'old', TZ, false)).toBeNull()
  })
})

describe('sidebarLine (slice 50 B16)', () => {
  it('ready gives the restart line', () => {
    expect(sidebarLine({ kind: 'ready', current: cur, version: '0.7.3' })).toEqual({ text: 'Update 0.7.3 ready', action: 'restart' })
  })
  it('install-failed gives the settings line (slice 193 B6)', () => {
    expect(sidebarLine({ kind: 'install-failed', current: '0.9.8', version: '0.9.9', step: 'rename' })).toEqual({ text: 'Update 0.9.9 failed', action: 'settings' })
  })
  it('unverified gives the settings line', () => {
    expect(sidebarLine({ kind: 'unverified', current: cur, version: '0.7.3', check: 'team' })).toEqual({ text: 'Update 0.7.3 could not be verified', action: 'settings' })
  })
  it('null for every other kind', () => {
    const others: UpdateStatus[] = [
      { kind: 'unsupported' },
      { kind: 'off', current: cur },
      { kind: 'idle', current: cur, checkedAt: null },
      { kind: 'idle', current: cur, checkedAt: '2026-11-07T13:32:00Z' },
      { kind: 'checking', current: cur },
      { kind: 'downloading', current: cur, version: '0.7.3' },
      { kind: 'failed', current: cur, reason: 'x', checkedAt: '2026-11-07T13:32:00Z' },
      { kind: 'no-gh', current: cur }
    ]
    for (const s of others) expect(sidebarLine(s)).toBeNull()
  })
})
