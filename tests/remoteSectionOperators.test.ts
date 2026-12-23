import { describe, expect, it } from 'vitest'
import type { Operator, SessionSummary } from '../src/shared/contracts'
import type { RemoteOpenGroup, RemoteOperatorGroup } from '../src/shared/remote'
import { remoteOpenCount, withoutOperatorConversations } from '../src/renderer/src/remote/remoteSectionModel'
import { summary } from './overviewHelpers'

// Slice 221 (B2): a conversation of another Mac's operator is listed under the operator only.
const op = (over: Partial<Operator> = {}): Operator => ({
  id: 'o1', name: 'Ops', icon: null, color: null, profileId: 'p1', homePath: '/Users/x/Ops', homeKind: 'dozer', instructions: '', showFiles: false, createdAt: '2026-12-23T08:00:00.000Z', removedAt: null, ...over
})
const opGroup = (hostId: string, operators: Operator[] = [op()]): RemoteOperatorGroup => ({ hostId, name: 'Mini', state: 'open', operators })
const at = (id: string, path: string): SessionSummary => summary({ id, projectPath: path })
const open = (sessions: SessionSummary[], more = 0, hostId: string | null = 'h1'): RemoteOpenGroup => ({ hostId, name: 'Mini', state: 'open', sessions, more })
const both = [at('a', '/Users/x/Ops'), at('b', '/Users/x/repo')]

describe('withoutOperatorConversations (B2.1)', () => {
  it('keeps only the sessions that are not of an operator of that host', () => {
    const out = withoutOperatorConversations([open(both)], [opGroup('h1')])
    expect(out).toHaveLength(1)
    expect(out[0]!.sessions.map((s) => s.id)).toEqual(['b'])
  })

  it('leaves out a group the filter empties, unless rows were cut', () => {
    expect(withoutOperatorConversations([open([both[0]!])], [opGroup('h1')])).toEqual([])
    const out = withoutOperatorConversations([open([both[0]!], 2)], [opGroup('h1')])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ sessions: [], more: 2 })
  })

  it('leaves a group of another host, or of This Mac, as it is', () => {
    const g = open(both)
    expect(withoutOperatorConversations([g], [opGroup('h2')])[0]).toBe(g)
    const local = open(both, 0, null)
    expect(withoutOperatorConversations([local], [opGroup('h1')])[0]).toBe(local)
  })

  it('a removed operator does not filter its folder', () => {
    const out = withoutOperatorConversations([open(both)], [opGroup('h1', [op({ removedAt: '2026-12-23T09:00:00.000Z' })])])
    expect(out[0]!.sessions.map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('the pill counts what is left', () => {
    expect(remoteOpenCount(withoutOperatorConversations([open(both)], [opGroup('h1')]))).toBe(1)
  })
})
