import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { SessionSummary } from '../src/shared/contracts'
import type { RemoteOpenGroup } from '../src/shared/remote'
import { REMOTE_HEADING, groupBody, moreLine, remoteSectionVisible } from '../src/renderer/src/remote/remoteSectionModel'

// Slice 127c: the Remote section. The rules are the pure model src/renderer/src/remote/remoteSectionModel.ts; the JSX files get source checks
// (no browser in npm test), as tests/remoteSwitchLayer.test.ts does.
const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const summary = (id: string): SessionSummary => ({ id }) as SessionSummary
const group = (over: Partial<RemoteOpenGroup> = {}): RemoteOpenGroup => ({ hostId: 'h1', name: 'Mini', state: 'open', sessions: [summary('s1')], more: 0, ...over })

describe('Remote section wording (127c, decision 1496)', () => {
  it('the heading is Remote', () => {
    expect(REMOTE_HEADING).toBe('Remote')
  })

  it('an open group with sessions shows its rows and no line', () => {
    expect(groupBody(group())).toEqual({ kind: 'rows', line: null, retry: false })
  })

  it('a group without sessions says Nothing open on <name>.', () => {
    expect(groupBody(group({ sessions: [] }))).toEqual({ kind: 'line', line: 'Nothing open on Mini.', retry: false })
  })

  it('R1 (134b): an open group with no rows but cut rows shows only the more line', () => {
    expect(groupBody(group({ sessions: [], more: 3 }))).toEqual({ kind: 'rows', line: null, retry: false })
  })

  it('connecting says Connecting to <name>…', () => {
    expect(groupBody(group({ state: 'connecting', sessions: [] }))).toEqual({ kind: 'line', line: 'Connecting to Mini…', retry: false })
  })

  it('unreachable says <name> is not reachable. with Retry', () => {
    expect(groupBody(group({ state: 'unreachable', sessions: [] }))).toEqual({ kind: 'line', line: 'Mini is not reachable.', retry: true })
  })

  it('a group that is not open shows its line even when it still holds old sessions', () => {
    expect(groupBody(group({ state: 'unreachable' })).kind).toBe('line')
  })

  it('more reads and <n> more on <name>, and only when n > 0', () => {
    expect(moreLine(group({ more: 5 }))).toBe('and 5 more on Mini')
    expect(moreLine(group({ more: 0 }))).toBeNull()
  })

  it('the This Mac group reads the same way', () => {
    expect(moreLine(group({ hostId: null, name: 'This Mac', more: 2 }))).toBe('and 2 more on This Mac')
  })
})

describe('Remote section visibility and placement (127c)', () => {
  it('the section is absent with no groups', () => {
    expect(remoteSectionVisible([])).toBe(false)
    expect(remoteSectionVisible([group()])).toBe(true)
  })

  it('Slots.tsx renders it after Scheduled, the last section (slice 210b, P16: Operators, Spaces, Chats, Scheduled, Remote)', () => {
    const slots = src('overview/Slots.tsx')
    const scheduled = slots.indexOf('<ScheduledSection />')
    const remote = slots.indexOf('<RemoteSection />')
    const spaces = slots.indexOf('<SpacesSection />')
    expect(scheduled).toBeGreaterThan(-1)
    expect(remote).toBeGreaterThan(scheduled)
    expect(spaces).toBeGreaterThan(-1)
    expect(spaces).toBeLessThan(scheduled)
  })

  it('the component renders nothing without groups and Retry calls retryWatch', () => {
    const section = src('remote/RemoteSection.tsx')
    expect(section).toContain('remoteSectionVisible(')
    expect(section).toContain('Retry')
    expect(src('remote/useRemoteOpen.ts')).toContain('retryWatch(')
  })

  it('the groups follow remote:open (one hook shared by the provider and the section) and the click follows remote:open-session', () => {
    expect(src('remote/useRemoteGroups.ts')).toContain("'remote:open'")
    expect(src('remote/useRemoteOpen.ts')).toContain("'remote:open-session'")
  })
})

// Slice 128b (decisions 1505, 1509): the switch-and-open path of 127c (decision 1492) is gone; a click opens the route remote-session (tests/remoteInlineView.test.ts).
