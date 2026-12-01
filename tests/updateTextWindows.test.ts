import { describe, expect, it } from 'vitest'
import type { UpdateStatus } from '../src/shared/contracts'
import { keepLine, updateLineText } from '../src/renderer/src/updates/updateText'

const TZ = 'Europe/Brussels'
const cur = '0.7.2'

describe('updateLineText on Windows (slice 118 B13)', () => {
  it('no-gh names winget', () => {
    expect(updateLineText({ kind: 'no-gh', current: cur }, TZ, true)).toBe('gh is not installed. Install it with winget install GitHub.cli, then run gh auth login.')
    expect(keepLine({ kind: 'no-gh', current: cur }, null, TZ, true)).toBe('gh is not installed. Install it with winget install GitHub.cli, then run gh auth login.')
  })
  it('unsupported says why, per reason (slice 130a B6)', () => {
    const line = (status: UpdateStatus): string | null => updateLineText(status, TZ, true)
    expect(line({ kind: 'unsupported', reason: 'build' })).toBe('This copy does not update itself: it is a build from builds\\.')
    expect(line({ kind: 'unsupported', reason: 'test' })).toBe('This copy does not update itself: it is a test copy.')
    expect(line({ kind: 'unsupported', reason: 'unpackaged' })).toBe('This copy does not update itself: it is not a packaged app.')
    expect(line({ kind: 'unsupported', reason: 'location' })).toBe('This copy does not update itself: it lies in a drive root or on a network folder.')
    expect(line({ kind: 'unsupported', reason: 'foreign', detail: 'notes.txt' })).toBe('This copy does not update itself: its folder holds other files too (notes.txt).')
    expect(line({ kind: 'unsupported', reason: 'arch', detail: 'arm64' })).toBe('This copy does not update itself: there is no Windows release for arm64.')
  })
  it('unsupported without a reason on Windows', () => {
    expect(updateLineText({ kind: 'unsupported' }, TZ, true)).toBe('This copy does not update itself.')
  })
  it('the Mac keeps its line even with a reason', () => {
    expect(updateLineText({ kind: 'unsupported', reason: 'foreign', detail: 'a' }, TZ, false)).toBe('Updates only for the copy in /Applications.')
  })
  it('the Mac lines stay with windows false', () => {
    expect(updateLineText({ kind: 'no-gh', current: cur }, TZ, false)).toBe('gh is not installed. Install it with Homebrew, then run gh auth login.')
    expect(updateLineText({ kind: 'unsupported' }, TZ, false)).toBe('Updates only for the copy in /Applications.')
  })
  it('every other kind is the same in both', () => {
    const others: UpdateStatus[] = [
      { kind: 'idle', current: cur, checkedAt: '2026-11-07T13:32:00Z' },
      { kind: 'checking', current: cur },
      { kind: 'downloading', current: cur, version: '0.7.3' },
      { kind: 'ready', current: cur, version: '0.7.3' },
      { kind: 'unverified', current: cur, version: '0.7.3', check: 'SHA-256' },
      { kind: 'failed', current: cur, reason: 'x' },
      { kind: 'off', current: cur }
    ] as UpdateStatus[]
    for (const s of others) expect(updateLineText(s, TZ, true)).toBe(updateLineText(s, TZ, false))
  })
})
