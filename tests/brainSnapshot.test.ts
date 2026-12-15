import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBrainChangeNotifier } from '../src/main/brain/changed'
import { buildBrainSnapshot, type BrainSnapshotDeps } from '../src/main/brain/snapshot'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import type { LinkGrants } from '../src/main/sessionLinks/grants'
import type { ChatEvent, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { summary } from './overviewHelpers'

// Slice 97a, B3: what the brain asks of main: links between open sessions, pending requests, last output.
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const request = (sessionId: string, toolName: string, input: Record<string, unknown>, id = `r-${sessionId}`): PermissionRequest => ({ id, sessionId, toolName, input, hasSuggestions: false, blockedPath: null, decisionReason: null, createdAt: '2026-11-24T10:00:00.000Z' })
const message = (text: string, extra: Partial<Extract<ChatEvent, { type: 'assistant_message' }>> = {}): ChatEvent => ({ type: 'assistant_message', messageId: 'm', blocks: [{ type: 'text', text }], model: 'x', at: '2026-11-24T10:00:00.000Z', ...extra })

const NOW = Date.parse('2026-12-15T12:00:00.000Z')

function deps(over: Partial<Omit<BrainSnapshotDeps, 'grants'>> & { all?: SessionSummary[]; grants?: Array<[string, string]> } = {}): BrainSnapshotDeps {
  const all = over.all ?? []
  return {
    lastActivity: over.lastActivity ?? (() => undefined),
    now: over.now ?? (() => NOW),
    grants: { list: () => (over.grants ?? []).map(([readerId, targetId], i) => ({ readerId, targetId, createdAt: `2026-11-24T10:00:0${i}.000Z` })) },
    summaries: () => all,
    pending: over.pending ?? (() => []),
    events: over.events ?? (() => undefined)
  }
}

describe('links', () => {
  it('keeps only grants between two open Claunes sessions', () => {
    const all = [summary({ id: A }), summary({ id: B }), summary({ id: C, status: 'done' }), summary({ id: D, origin: 'import' })]
    const snap = buildBrainSnapshot(deps({ all, grants: [[A, B], [A, C], [A, D], [A, 'gone']] }))
    expect(snap.links).toEqual([{ readerId: A, targetId: B }])
  })
})

describe('pending', () => {
  it('names the oldest request of a live session: permission and question, question text without its prefix', () => {
    const all = [summary({ id: A, status: 'waiting', waitingKind: 'permission' }), summary({ id: B, status: 'waiting', waitingKind: 'question' })]
    const requests: Record<string, PermissionRequest[]> = {
      [A]: [request(A, 'Bash', { command: 'ls -la' }, 'ra1'), request(A, 'Read', { file_path: '/x' }, 'ra2')],
      [B]: [request(B, 'AskUserQuestion', { questions: [{ question: 'Which branch?' }] }, 'rb1')]
    }
    const snap = buildBrainSnapshot(deps({ all, pending: (id) => requests[id] ?? [] }))
    expect(snap.pending[A]).toEqual({ requestId: 'ra1', kind: 'permission', text: expect.stringContaining('Bash: '), whole: 'ls -la' })
    expect(snap.pending[A]!.text).toContain('ls -la')
    expect(snap.pending[B]).toEqual({ requestId: 'rb1', kind: 'question', text: 'Which branch?' })
  })

  it('carries the whole command of a plain shell request (slice 176 B4), none for a long one or another tool', () => {
    const all = [summary({ id: A, status: 'waiting', waitingKind: 'permission', projectPath: '/work/alpha' }), summary({ id: B, status: 'waiting', waitingKind: 'permission' })]
    const long = 'echo ' + 'x'.repeat(400)
    const requests: Record<string, PermissionRequest[]> = { [A]: [request(A, 'Bash', { command: long })], [B]: [request(B, 'Read', { file_path: '/x' })] }
    const snap = buildBrainSnapshot(deps({ all, pending: (id) => requests[id] ?? [] }))
    expect(snap.pending[A]!.whole).toBe(long)
    expect(snap.pending[A]!.text.length).toBeLessThan(long.length)
    expect(snap.pending[B]).not.toHaveProperty('whole')
  })

  it('has no entry for a session without a pending request', () => {
    const snap = buildBrainSnapshot(deps({ all: [summary({ id: A })] }))
    expect(snap.pending).toEqual({})
  })
})

describe('lastOutput', () => {
  it('collapses whitespace and cuts 400 characters to 160 plus an ellipsis', () => {
    const text = Array.from({ length: 40 }, (_, i) => `line${String(i).padStart(2, '0')} xx`).join('\n')
    expect(text.length).toBeGreaterThanOrEqual(300)
    const long = (text + '\n' + 'y'.repeat(400)).slice(0, 400)
    const snap = buildBrainSnapshot(deps({ all: [summary({ id: A })], events: (id) => (id === A ? [message(long)] : undefined) }))
    const out = snap.lastOutput[A]!
    expect(out).toHaveLength(161)
    expect(out.endsWith('…')).toBe(true)
    expect(out).not.toMatch(/\n/)
    expect(out.slice(0, 160)).toBe(long.replace(/\s+/g, ' ').slice(0, 160))
  })

  it('takes the last top-level assistant message that has text, joins text blocks with a space', () => {
    const events: ChatEvent[] = [
      message('first'),
      { type: 'assistant_message', messageId: 'm2', blocks: [{ type: 'text', text: 'one' }, { type: 'tool_use', id: 't', name: 'Bash', input: {} }, { type: 'text', text: 'two' }], model: 'x', at: 'a' },
      message('from a subagent', { parentToolUseId: 'tool-1' }),
      { type: 'assistant_message', messageId: 'm3', blocks: [{ type: 'tool_use', id: 't2', name: 'Bash', input: {} }], model: 'x', at: 'a' }
    ]
    const snap = buildBrainSnapshot(deps({ all: [summary({ id: A })], events: () => events }))
    expect(snap.lastOutput[A]).toBe('one two')
  })

  it('leaves a session without assistant text, and a session that is not live, out', () => {
    const snap = buildBrainSnapshot(deps({ all: [summary({ id: A }), summary({ id: B })], events: (id) => (id === A ? [{ type: 'notice', level: 'info', text: 'hi', at: 'a' }] : undefined) }))
    expect(snap.lastOutput).toEqual({})
  })
})

describe('quiet (slice 176 B3)', () => {
  const quietOf = (status: SessionSummary['status'], ago: number | undefined, over: Partial<SessionSummary> = {}) =>
    buildBrainSnapshot(deps({ all: [summary({ id: A, status, ...over })], lastActivity: () => (ago === undefined ? undefined : NOW - ago) })).quiet
  it('a working session quiet for exactly 600,000 ms is quiet, with the ISO time of its last activity', () => {
    expect(quietOf('working', 600_000)).toEqual({ [A]: new Date(NOW - 600_000).toISOString() })
  })
  it('not at 599,999 ms', () => {
    expect(quietOf('working', 599_999)).toEqual({})
  })
  it('not with a running task', () => {
    expect(quietOf('working', 700_000, { runningTasks: 1 })).toEqual({})
    expect(quietOf('working', 700_000, { runningTasks: 0 })).toEqual({ [A]: new Date(NOW - 700_000).toISOString() })
  })
  it('not while waiting, idle or without a known last activity', () => {
    expect(quietOf('waiting', 700_000, { waitingKind: 'permission' })).toEqual({})
    expect(quietOf('idle', 700_000)).toEqual({})
    expect(quietOf('working', undefined)).toEqual({})
  })
  it('not for a session that is not open', () => {
    expect(quietOf('working', 700_000, { origin: 'import' })).toEqual({})
  })
})

describe('brain:changed', () => {
  afterEach(() => vi.useRealTimers())

  it('three grant additions within 1,000 ms emit one brain:changed', () => {
    vi.useFakeTimers()
    const emitted: number[] = []
    const changed = createBrainChangeNotifier(() => emitted.push(Date.now()))
    const added = new Set<string>()
    const grants: LinkGrants = { add: (r, t) => !added.has(`${r}${t}`) && !!added.add(`${r}${t}`), has: () => false, copy: () => undefined, list: () => [] }
    const links = createSessionLinks({
      grants,
      getSummary: (id) => summary({ id, origin: 'claunes' }),
      manager: () => ({}) as never,
      brainChanged: () => changed.notify()
    })
    const reader = summary({ id: A })
    links.recordLinks(reader, sessionLinkOf(B))
    vi.advanceTimersByTime(200)
    links.recordLinks(reader, sessionLinkOf(C))
    vi.advanceTimersByTime(200)
    links.grantChild(A, D)
    expect(emitted).toHaveLength(0)
    vi.advanceTimersByTime(1000)
    expect(emitted).toHaveLength(1)
    links.recordLinks(reader, sessionLinkOf(B)) // not new: no grant, no event
    vi.advanceTimersByTime(2000)
    expect(emitted).toHaveLength(1)
    links.copyGrants(A, B)
    vi.advanceTimersByTime(1000)
    expect(emitted).toHaveLength(2)
  })
})
