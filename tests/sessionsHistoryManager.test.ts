import { describe, expect, it, vi } from 'vitest'
import type { Account, ChatEvent } from '../src/shared/contracts'
import type { SessionManagerDeps } from '../src/main/sessions/manager'
import type { HistoryLoad, HistorySubject } from '../src/main/sessions/history'
import { assistantText, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

const AT = '2026-11-05T10:00:00.000Z'
const q1: ChatEvent = { type: 'user_message', id: 'u1', text: 'q1', attachments: [], at: AT }
const a1: ChatEvent = { type: 'assistant_message', messageId: 'm1', blocks: [{ type: 'text', text: 'a1' }], model: 'fake', at: AT }
const LOADED: HistoryLoad = { kind: 'loaded', events: [q1, a1], from: 'account', dropped: 0 }
const CONTINUE_NOTICE = 'The messages above are from an earlier run of this session, read from its transcript. Send a message to continue it.'

type Loader = NonNullable<SessionManagerDeps['loadHistory']>

function setup(
  loadHistory?: Loader,
  accounts: Account[] = [makeAccount({ id: 'A' }), makeAccount({ id: 'B', label: 'Beta', configDir: '/tmp/claunes-test/accounts/B/claude' })],
  extra: Partial<SessionManagerDeps> = {}
) {
  return createHarness([makeProfile({ id: 'p1', accountId: 'A' })], accounts, { ...(loadHistory ? { loadHistory } : {}), ...extra })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const typesOf = (events: ChatEvent[]): string[] => events.map((e) => e.type)

describe('stored sessions load their history (B4, B5)', () => {
  it('15: the history sits before the notice and the status, and is never emitted', async () => {
    const h = setup(async () => LOADED)
    h.repository.upsert(summary({ id: 'old', accountId: 'A', status: 'idle' }))
    const events = await h.manager.loadEvents('old')
    expect(typesOf(events)).toEqual(['user_message', 'assistant_message', 'notice', 'status'])
    expect(events[2]).toMatchObject({ type: 'notice', text: CONTINUE_NOTICE })
    expect(h.events('old').some((e) => e.type === 'user_message')).toBe(false)
  })

  it('16: events() is just the status while the load runs; loadEvents waits for it', async () => {
    const d = deferred<HistoryLoad>()
    const h = setup(() => d.promise)
    h.repository.upsert(summary({ id: 'old', accountId: 'A' }))
    expect(typesOf(h.manager.events('old'))).toEqual(['status'])
    const pending = h.manager.loadEvents('old')
    d.resolve(LOADED)
    expect(typesOf(await pending).slice(0, 2)).toEqual(['user_message', 'assistant_message'])
  })

  it('17: send waits for the history before it starts a process, and lands after it', async () => {
    const d = deferred<HistoryLoad>()
    const h = setup(() => d.promise)
    h.repository.upsert(summary({ id: 'old', accountId: 'A', status: 'idle' }))
    void h.manager.send('old', 'carry on')
    await flush()
    expect(h.runs).toHaveLength(0)
    d.resolve(LOADED)
    await flush()
    expect(h.runs).toHaveLength(1)
    expect(h.runs[0]!.options.resume).toBe('old')
    const events = await h.manager.loadEvents('old')
    const notice = events.findIndex((e) => e.type === 'notice' && e.text === CONTINUE_NOTICE)
    const sent = events.findIndex((e) => e.type === 'user_message' && e.text === 'carry on')
    expect(notice).toBeGreaterThan(-1)
    expect(sent).toBeGreaterThan(notice)
  })

  it('18: a failing loader shows the failed notice and does not stop the resume', async () => {
    const h = setup(async () => {
      throw new Error('boom')
    })
    h.repository.upsert(summary({ id: 'old', accountId: 'A', status: 'idle' }))
    const events = await h.manager.loadEvents('old')
    expect(events.some((e) => e.type === 'notice' && e.level === 'warning' && e.text.includes('(boom)'))).toBe(true)
    await h.manager.send('old', 'carry on')
    expect(h.runs).toHaveLength(1)
  })

  it('19: an empty stored session has no history and no notice', async () => {
    const loader = vi.fn<Loader>(async () => LOADED)
    const h = setup(loader)
    h.repository.upsert(summary({ id: 'empty', accountId: 'A', started: false }))
    const events = await h.manager.loadEvents('empty')
    expect(loader).not.toHaveBeenCalled()
    expect(typesOf(events)).toEqual(['status'])
  })

  it('20: an unstarted continuation shows its source conversation and the no-cache note', async () => {
    const loader = vi.fn<Loader>(async () => LOADED)
    const h = setup(loader)
    h.repository.upsert(summary({ id: 'src', accountId: 'A', projectPath: '/work/p' }))
    h.repository.upsert(summary({ id: 'c', accountId: 'B', projectPath: '/work/p', started: false, continuedFromId: 'src' }))
    const events = await h.manager.loadEvents('c')
    expect(loader).toHaveBeenCalledTimes(1)
    const [subject, account] = loader.mock.calls[0] as [HistorySubject, Account | undefined]
    expect(subject).toEqual({ id: 'src', projectPath: '/work/p', accountId: 'A' })
    expect(account?.id).toBe('B')
    expect(typesOf(events)).toEqual(['user_message', 'assistant_message', 'notice', 'status'])
    expect(events[2]).toMatchObject({ type: 'notice', text: expect.stringContaining('Continued from another account') })
  })

  it('21: a continuation that has started reads its own transcript', async () => {
    const loader = vi.fn<Loader>(async () => LOADED)
    const h = setup(loader)
    h.repository.upsert(summary({ id: 'src', accountId: 'A' }))
    h.repository.upsert(summary({ id: 'c', accountId: 'B', continuedFromId: 'src' }))
    await h.manager.loadEvents('c')
    expect(loader).toHaveBeenCalledTimes(1)
    expect(loader.mock.calls[0]![0].id).toBe('c')
  })

  it('22: a resume from the archive loads the history before the process starts', async () => {
    let startsAtLoad = -1
    const holder: { h?: ReturnType<typeof setup> } = {}
    const h = setup(async () => {
      startsAtLoad = holder.h!.runs.length
      return LOADED
    })
    holder.h = h
    await h.manager.start({ profileId: 'p1', projectPath: '/w', firstMessage: 'go', resumeSessionId: 'x' })
    expect(startsAtLoad).toBe(0)
    const events = await h.manager.loadEvents('x')
    const history = events.findIndex((e) => e.type === 'user_message' && e.text === 'q1')
    const sent = events.findIndex((e) => e.type === 'user_message' && e.text === 'go')
    expect(history).toBeGreaterThan(-1)
    expect(sent).toBeGreaterThan(history)
  })

  it('23: loading twice asks the loader once', async () => {
    const loader = vi.fn<Loader>(async () => LOADED)
    const h = setup(loader)
    h.repository.upsert(summary({ id: 'old', accountId: 'A' }))
    await h.manager.loadEvents('old')
    await h.manager.loadEvents('old')
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('24: a deleted account gives the loader no account but keeps the stored account id', async () => {
    const loader = vi.fn<Loader>(async () => LOADED)
    const h = setup(loader, [makeAccount({ id: 'A', deletedAt: '2026-11-05T09:00:00.000Z' })])
    h.repository.upsert(summary({ id: 'old', accountId: 'A', projectPath: '/work/p' }))
    await h.manager.loadEvents('old')
    const [subject, account] = loader.mock.calls[0] as [HistorySubject, Account | undefined]
    expect(account).toBeUndefined()
    expect(subject).toEqual({ id: 'old', projectPath: '/work/p', accountId: 'A' })
  })

  it('25: without a loader the two old notices stay', async () => {
    const h = setup()
    h.repository.upsert(summary({ id: 'old', accountId: 'A', status: 'idle' }))
    h.repository.upsert(summary({ id: 'int', accountId: 'A', status: 'interrupted' }))
    const notices = (id: string): string[] => h.manager.events(id).flatMap((e) => (e.type === 'notice' ? [e.text] : []))
    expect(notices('old')).toEqual(['This session is from an earlier run; its earlier messages are not shown here.'])
    expect(notices('int')).toEqual(['This session is from an earlier run. Send a message to resume it.'])
  })
})

describe('archive resume (review round 1)', () => {
  it('26: the title generator gets the new first message and its reply, not a message of the history', async () => {
    const onTurnFinished = vi.fn()
    const h = setup(async () => ({ kind: 'loaded', events: [q1, a1], from: 'archive', dropped: 3 }), undefined, { onTurnFinished })
    await h.manager.start({ profileId: 'p1', projectPath: '/w', firstMessage: 'go', resumeSessionId: 'x' })
    h.runs[0]!.emit(assistantText('x', 'the reply to go'))
    h.runs[0]!.emit(resultSuccess('x'))
    await flush()
    expect(onTurnFinished).toHaveBeenCalledOnce()
    expect(onTurnFinished.mock.calls[0]![0]).toMatchObject({ firstMessage: 'go', firstReply: 'the reply to go' })
  })

  it('27: loadEvents and a send during the history load of an archive resume wait for it', async () => {
    const d = deferred<HistoryLoad>()
    const h = setup(() => d.promise)
    const started = h.manager.start({ profileId: 'p1', projectPath: '/w', firstMessage: 'go', resumeSessionId: 'x' })
    await flush()
    expect(h.runs).toHaveLength(0)
    let loadedEarly = false
    const pending = h.manager.loadEvents('x').then((events) => {
      loadedEarly = true
      return events
    })
    const sent = h.manager.send('x', 'again').catch(() => undefined)
    await flush()
    expect(loadedEarly).toBe(false)
    expect(h.runs).toHaveLength(0)
    d.resolve(LOADED)
    await started
    await sent
    expect(typesOf(await pending).slice(0, 2)).toEqual(['user_message', 'assistant_message'])
    expect((await pending).some((e) => e.type === 'user_message' && e.text === 'q1')).toBe(true)
  })

  it('28: a first turn without top-level text does not hand the old history reply to the title generator', async () => {
    const onTurnFinished = vi.fn()
    const h = setup(async () => LOADED, undefined, { onTurnFinished })
    await h.manager.start({ profileId: 'p1', projectPath: '/w', firstMessage: 'go', resumeSessionId: 'x' })
    h.runs[0]!.emit(resultSuccess('x'))
    await flush()
    expect(onTurnFinished).toHaveBeenCalledOnce()
    expect(onTurnFinished.mock.calls[0]![0]).toMatchObject({ firstMessage: 'go', firstReply: '' })
  })

  it('29: a send during the load of an archive resume reuses the one process that start launches', async () => {
    const d = deferred<HistoryLoad>()
    const shell = deferred<string | undefined>() // holds `launch` in the gap before it sets `live.run`
    const h = setup(() => d.promise, undefined, { loginShellPath: () => shell.promise })
    const started = h.manager.start({ profileId: 'p1', projectPath: '/w', firstMessage: 'go', resumeSessionId: 'x' })
    await flush()
    const sent = h.manager.send('x', 'again')
    await flush()
    d.resolve(LOADED)
    await flush()
    await flush()
    shell.resolve(undefined)
    await started
    await sent
    await flush()
    expect(h.runs).toHaveLength(1)
    const texts = h.runs[0]!.sentPrompts.map((m) => JSON.stringify(m.message.content))
    expect(texts).toHaveLength(2)
    expect(texts[0]).toContain('go')
    expect(texts[1]).toContain('again')
  })
})
