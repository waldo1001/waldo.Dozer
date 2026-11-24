import { describe, expect, it } from 'vitest'
import type { LinkGrants } from '../src/main/sessionLinks/grants'
import { LinkService, WAIT_MAX_MS, WAIT_POLL_MS, type LinkServiceDeps } from '../src/main/sessionLinks/service'
import type { LinkSubject } from '../src/main/sessionLinks/view'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { summary } from './overviewHelpers'

const R = '11111111-1111-4111-8111-111111111111' // the reader
const A = '0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708' // the target
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' // a continuation of A
const AT = '2026-11-07T10:00:00.000Z'

function subjectOf(id: string, over: Partial<SessionSummary> = {}, rest: Partial<LinkSubject> = {}): LinkSubject {
  return { summary: summary({ id, title: `Session ${id.slice(0, 4)}`, status: 'idle', accountId: 'a1', ...over }), accountLabel: 'Test-Alpha', pending: [], runningSubagents: 0, continuedAs: null, ...rest }
}

function setup(opts: { granted?: Array<[string, string]> } = {}) {
  const pairs = new Set((opts.granted ?? [[R, A]]).map(([r, t]) => `${r}>${t}`))
  const grants: LinkGrants = {
    add: (r, t) => !pairs.has(`${r}>${t}`) && !!pairs.add(`${r}>${t}`),
    has: (r, t) => pairs.has(`${r}>${t}`),
    copy: () => undefined,
    list: () => []
  }
  const state = {
    clock: 1_000_000,
    sleeps: 0,
    readerBusy: true,
    subjects: new Map<string, LinkSubject>([[A, subjectOf(A)]]),
    chains: {} as Record<string, string[]>,
    events: {} as Record<string, ChatEvent[]>,
    onSleep: (_n: number): void => undefined
  }
  const deps: LinkServiceDeps = {
    grants,
    subject: (id) => state.subjects.get(id),
    chain: (id) => state.chains[id] ?? [id],
    loadEvents: async (id) => state.events[id] ?? [],
    readerBusy: () => state.readerBusy,
    now: () => state.clock,
    sleep: async (ms) => {
      state.clock += ms
      state.sleeps += 1
      state.onSleep(state.sleeps)
    }
  }
  return { service: new LinkService(deps), state }
}

const target = (s: ReturnType<typeof setup>): SessionSummary => s.state.subjects.get(A)!.summary
const patch = (s: ReturnType<typeof setup>, over: Partial<SessionSummary>, rest: Partial<LinkSubject> = {}): void => {
  const old = s.state.subjects.get(A)!
  s.state.subjects.set(A, { ...old, ...rest, summary: { ...old.summary, ...over } })
}

describe('refusals (B11)', () => {
  const cases: Array<[string, (s: ReturnType<typeof setup>) => Promise<{ text: string; isError: boolean }>, string]> = [
    ['not a link', (s) => s.service.read(R, { link: 'https://example.com' }), 'That is not a session link. A link looks like claunes://session/<id>.'],
    ['the reader\'s own link', (s) => s.service.read(R, { link: sessionLinkOf(R) }), 'That link is this session itself.'],
    [
      'no grant',
      (s) => s.service.read(R, { link: sessionLinkOf('dddddddd-dddd-4ddd-8ddd-dddddddddddd') }),
      "This session has no access to that session. Only links the user typed or pasted into this session's own messages count. Ask the user to paste the link here."
    ],
    ['grant, session gone', (s) => { s.state.subjects.delete(A); return s.service.read(R, { link: sessionLinkOf(A) }) }, 'That session no longer exists in Claunes.'],
    ['two cursors', (s) => s.service.read(R, { link: sessionLinkOf(A), before: 1, after: 2 }), 'Use only one of before, after and entry.'],
    ['all three cursors', (s) => s.service.read(R, { link: sessionLinkOf(A), before: 1, after: 2, entry: 3 }), 'Use only one of before, after and entry.'],
    ['an entry that is not there', (s) => s.service.read(R, { link: sessionLinkOf(A), entry: 9 }), 'There is no entry 9 in that session.']
  ]
  for (const [name, run, text] of cases) {
    it(`read: ${name}`, async () => {
      expect(await run(setup())).toEqual({ text, isError: true })
    })
  }

  it('wait refuses the first four cases the same way', async () => {
    const s = setup()
    expect(await s.service.wait(R, { link: 'nope' })).toEqual({ text: cases[0]![2], isError: true })
    expect(await s.service.wait(R, { link: sessionLinkOf(R) })).toEqual({ text: cases[1]![2], isError: true })
    expect(await s.service.wait(R, { link: sessionLinkOf('dddddddd-dddd-4ddd-8ddd-dddddddddddd') })).toEqual({ text: cases[2]![2], isError: true })
    s.state.subjects.delete(A)
    expect(await s.service.wait(R, { link: sessionLinkOf(A) })).toEqual({ text: cases[3]![2], isError: true })
  })
})

describe('read and the grant rule (B12)', () => {
  it('reads a granted session, not as an error', async () => {
    const s = setup()
    s.state.events[A] = [{ type: 'user_message', id: 'u', text: 'hello from A', attachments: [], at: AT }]
    const out = await s.service.read(R, { link: sessionLinkOf(A) })
    expect(out.isError).toBe(false)
    expect(out.text).toContain('hello from A')
    expect(out.text).toContain('Status: idle')
  })

  it('a grant on A opens C, a continuation of A (chain [C, A])', async () => {
    const s = setup()
    s.state.subjects.set(C, subjectOf(C))
    s.state.chains[C] = [C, A]
    const out = await s.service.read(R, { link: sessionLinkOf(C) })
    expect(out.isError).toBe(false)
    expect(out.text).toContain(`Link: claunes://session/${C}`)
  })

  it('no grant: refused', async () => {
    const s = setup({ granted: [] })
    s.state.subjects.set(C, subjectOf(C))
    s.state.chains[C] = [C, A]
    const out = await s.service.read(R, { link: sessionLinkOf(C) })
    expect(out.isError).toBe(true)
    expect(out.text).toMatch(/has no access/)
    expect((await s.service.read(R, { link: sessionLinkOf(A) })).isError).toBe(true)
  })

  it('a grant on C does not open A', async () => {
    const s = setup({ granted: [[R, C]] })
    s.state.chains[A] = [A]
    expect((await s.service.read(R, { link: sessionLinkOf(A) })).isError).toBe(true)
  })

  it('passes the cursors on', async () => {
    const s = setup()
    s.state.events[A] = [1, 2, 3].map((n) => ({ type: 'user_message' as const, id: `u${n}`, text: `msg ${n}`, attachments: [], at: AT }))
    const out = await s.service.read(R, { link: sessionLinkOf(A), after: 1 })
    expect(out.text).toContain('[2] You: msg 3')
    expect(out.text).not.toContain('msg 2')
  })
})

describe('wait (B9, B10)', () => {
  it('an idle session with no subagents returns at once', async () => {
    const s = setup()
    s.state.events[A] = [{ type: 'assistant_message', messageId: 'm', blocks: [{ type: 'text', text: 'All done.' }], model: 'm', at: AT }]
    const out = await s.service.wait(R, { link: sessionLinkOf(A) })
    expect(out.isError).toBe(false)
    expect(out.text.split('\n')[0]).toBe('Stopped waiting: the session finished its turn')
    expect(out.text).toContain('Last from Claude: All done.')
    expect(out.text).toContain('Read the rest with read_session.')
    expect(s.state.sleeps).toBe(0)
  })

  it('an idle session with a running subagent keeps waiting until the count is 0', async () => {
    const s = setup()
    patch(s, {}, { runningSubagents: 1 })
    s.state.onSleep = (n) => {
      if (n === 3) patch(s, {}, { runningSubagents: 0 })
    }
    const out = await s.service.wait(R, { link: sessionLinkOf(A) })
    expect(out.text.split('\n')[0]).toBe('Stopped waiting: the session finished its turn')
    expect(s.state.sleeps).toBe(3)
  })

  it('a working session is polled every second until its state changes', async () => {
    const s = setup()
    patch(s, { status: 'working' })
    const clocks: number[] = []
    s.state.onSleep = (n) => {
      clocks.push(s.state.clock)
      if (n === 2) patch(s, { status: 'idle' })
    }
    await s.service.wait(R, { link: sessionLinkOf(A) })
    expect(WAIT_POLL_MS).toBe(1000)
    expect(clocks[1]! - clocks[0]!).toBe(1000)
  })

  const rows: Array<[string, Partial<SessionSummary>, Partial<LinkSubject>, string]> = [
    ['not started', { started: false, status: 'idle' }, {}, 'the session has not started'],
    ['continued', { status: 'done' }, { continuedAs: C }, 'the session was continued on another account'],
    ['done', { status: 'done' }, {}, 'the session is marked done'],
    ['waiting', { status: 'waiting', waitingKind: 'permission' }, {}, 'the session needs the user'],
    ['error', { status: 'error' }, {}, 'the session failed'],
    ['interrupted', { status: 'interrupted' }, {}, 'the session was interrupted'],
    ['out of usage', { status: 'idle', usageLimit: { at: AT, resetsAt: null, rateLimitType: null, overageDisabledReason: null } }, {}, 'the session is out of usage'],
    ['idle', { status: 'idle' }, {}, 'the session finished its turn']
  ]
  for (const [name, over, rest, reason] of rows) {
    it(`returns "${reason}" (${name})`, async () => {
      const s = setup()
      patch(s, over, rest)
      const out = await s.service.wait(R, { link: sessionLinkOf(A) })
      expect(out.text.split('\n')[0]).toBe(`Stopped waiting: ${reason}`)
      expect(out.isError).toBe(false)
      expect(s.state.sleeps).toBe(0)
    })
  }

  it('an out of usage session that is also idle is out of usage, not finished (row order)', async () => {
    const s = setup()
    patch(s, { status: 'error', usageLimit: { at: AT, resetsAt: null, rateLimitType: null, overageDisabledReason: null } })
    expect((await s.service.wait(R, { link: sessionLinkOf(A) })).text).toContain('Stopped waiting: the session failed')
  })

  it('a session that keeps working for 600,000 ms returns the 10 minute text', async () => {
    const s = setup()
    patch(s, { status: 'working' })
    const out = await s.service.wait(R, { link: sessionLinkOf(A) })
    expect(WAIT_MAX_MS).toBe(600_000)
    expect(out.text.split('\n')[0]).toBe('Stopped waiting: still working after 10 minutes (0 subagents running); call wait_for_session again to keep waiting')
    expect(s.state.clock - 1_000_000).toBeGreaterThanOrEqual(600_000)
    expect(s.state.clock - 1_000_000).toBeLessThan(602_000)
  })

  it('the 10 minute text counts the running subagents', async () => {
    const s = setup()
    patch(s, { status: 'idle' }, { runningSubagents: 2 })
    expect((await s.service.wait(R, { link: sessionLinkOf(A) })).text).toContain('still working after 10 minutes (2 subagents running)')
  })

  it('the reader going idle during a wait gives only "Wait cancelled." after the next poll', async () => {
    const s = setup()
    patch(s, { status: 'working' })
    s.state.onSleep = (n) => {
      if (n === 2) s.state.readerBusy = false
    }
    const out = await s.service.wait(R, { link: sessionLinkOf(A) })
    expect(out).toEqual({ text: 'Wait cancelled.', isError: false })
    expect(s.state.sleeps).toBe(2)
  })

  it('an aborted signal gives the same text', async () => {
    const s = setup()
    patch(s, { status: 'working' })
    const abort = new AbortController()
    s.state.onSleep = (n) => {
      if (n === 1) abort.abort()
    }
    expect(await s.service.wait(R, { link: sessionLinkOf(A) }, abort.signal)).toEqual({ text: 'Wait cancelled.', isError: false })
    expect(s.state.sleeps).toBe(1)
  })

  it('a reader that is not busy when it starts waiting is cancelled at once', async () => {
    const s = setup()
    s.state.readerBusy = false
    expect(await s.service.wait(R, { link: sessionLinkOf(A) })).toEqual({ text: 'Wait cancelled.', isError: false })
    expect(target(s).status).toBe('idle')
  })

  it('the session vanishing during a wait is the "no longer exists" refusal', async () => {
    const s = setup()
    patch(s, { status: 'working' })
    s.state.onSleep = () => s.state.subjects.delete(A)
    expect(await s.service.wait(R, { link: sessionLinkOf(A) })).toEqual({ text: 'That session no longer exists in Claunes.', isError: true })
  })
})
