import { describe, expect, it } from 'vitest'
import { createBrainActivity } from '../src/main/brain/activity'
import type { LinkGrants } from '../src/main/sessionLinks/grants'
import { LinkService, type LinkServiceDeps } from '../src/main/sessionLinks/service'
import type { LinkSubject } from '../src/main/sessionLinks/view'
import type { BrainSpark, SessionSummary } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { summary } from './overviewHelpers'

// Slice 97a, B2: LinkService tells the brain about every read and every wait; memory only.
const R = '11111111-1111-4111-8111-111111111111'
const A = '0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708'

function setup(granted = true) {
  const sparks: BrainSpark[] = []
  const activity = createBrainActivity((s) => sparks.push(s), () => new Date('2026-11-24T10:00:00.000Z'))
  const state = {
    clock: 1_000_000,
    sleeps: 0,
    status: 'working' as SessionSummary['status'],
    onSleep: (_n: number): void => undefined
  }
  const grants: LinkGrants = { add: () => true, has: (r, t) => granted && r === R && t === A, copy: () => undefined, list: () => [] }
  const subject = (): LinkSubject => ({ summary: summary({ id: A, title: 'Target', status: state.status, accountId: 'a1' }), accountLabel: 'Test-Alpha', pending: [], runningSubagents: 0, continuedAs: null })
  const deps: LinkServiceDeps = {
    grants,
    subject: (id) => (id === A ? subject() : undefined),
    chain: (id) => [id],
    loadEvents: async () => [],
    readerBusy: () => true,
    now: () => state.clock,
    sleep: async (ms) => {
      state.clock += ms
      state.sleeps += 1
      state.onSleep(state.sleeps)
    },
    activity
  }
  return { service: new LinkService(deps), sparks, state }
}

describe('read', () => {
  it('emits one read spark with reader and target for a granted link', async () => {
    const s = setup()
    const out = await s.service.read(R, { link: sessionLinkOf(A) })
    expect(out.isError).toBe(false)
    expect(s.sparks).toEqual([{ readerId: R, targetId: A, kind: 'read', at: '2026-11-24T10:00:00.000Z' }])
  })

  it('emits nothing for a refused read (no grant)', async () => {
    const s = setup(false)
    const out = await s.service.read(R, { link: sessionLinkOf(A) })
    expect(out.isError).toBe(true)
    expect(s.sparks).toEqual([])
  })

  it('emits nothing when the session is gone', async () => {
    const s = setup()
    const out = await s.service.read(R, { link: sessionLinkOf('0b5c1d2e-3f40-4a51-8b62-73c4d5e6f709') })
    expect(out.isError).toBe(true)
    expect(s.sparks).toEqual([])
  })
})

describe('wait', () => {
  it('emits wait-start, then wait-end once when the subject turns idle', async () => {
    const s = setup()
    s.state.onSleep = (n) => {
      if (n === 3) s.state.status = 'idle'
    }
    const out = await s.service.wait(R, { link: sessionLinkOf(A) })
    expect(out.isError).toBe(false)
    expect(s.sparks.map((x) => [x.kind, x.readerId, x.targetId])).toEqual([
      ['wait-start', R, A],
      ['wait-end', R, A]
    ])
  })

  it('also emits wait-end when the signal aborts', async () => {
    const s = setup()
    const abort = new AbortController()
    s.state.onSleep = (n) => {
      if (n === 2) abort.abort()
    }
    const out = await s.service.wait(R, { link: sessionLinkOf(A) }, abort.signal)
    expect(out.text).toBe('Wait cancelled.')
    expect(s.sparks.map((x) => x.kind)).toEqual(['wait-start', 'wait-end'])
  })

  it('emits wait-end when the loop throws', async () => {
    const s = setup()
    s.state.onSleep = () => {
      throw new Error('boom')
    }
    await expect(s.service.wait(R, { link: sessionLinkOf(A) })).rejects.toThrow('boom')
    expect(s.sparks.map((x) => x.kind)).toEqual(['wait-start', 'wait-end'])
  })

  it('emits nothing for a refused wait', async () => {
    const s = setup(false)
    await s.service.wait(R, { link: sessionLinkOf(A) })
    expect(s.sparks).toEqual([])
  })
})
