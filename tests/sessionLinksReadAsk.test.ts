import { describe, expect, it, vi } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import { LinkService, type LinkServiceDeps } from '../src/main/sessionLinks/service'
import type { LinkSubject } from '../src/main/sessionLinks/view'
import { summary } from './overviewHelpers'

// Slice 152d (D8): the read card of the Assistant: `readAsk`, `askRead` and `sessionRead` of the link service.

const TARGET = '0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708'
const LINK = `claunes://session/${TARGET}`

function setup(opts: { answer?: boolean; withAsk?: boolean; granted?: boolean } = {}) {
  const reads = new Set<string>()
  const granted = new Set<string>(opts.granted ? [`reader>${TARGET}`] : [])
  const events: ChatEvent[] = []
  const subject: LinkSubject = { summary: summary({ id: TARGET, title: 'Target', origin: 'claunes' }), accountLabel: 'Test-Acct', pending: [], continuedAs: null, runningSubagents: 0 }
  const state = { answer: opts.answer ?? true, asked: 0, subjectGone: false, origin: 'claunes' as 'claunes' | 'external' }
  const askRead = vi.fn(async (readerId: string, targetId: string) => {
    state.asked++
    if (state.answer) reads.add(`${readerId}>${targetId}`)
    return state.answer
  })
  const deps: LinkServiceDeps = {
    grants: { has: (r: string, t: string) => granted.has(`${r}>${t}`) } as never,
    subject: () => (state.subjectGone ? undefined : { ...subject, summary: { ...subject.summary, origin: state.origin } }),
    chain: (id) => [id],
    loadEvents: async () => events,
    readerBusy: () => true,
    now: () => 0,
    sleep: async () => undefined,
    ...(opts.withAsk === false ? {} : { askRead, sessionRead: (r: string, t: string) => reads.has(`${r}>${t}`) })
  }
  return { service: new LinkService(deps), askRead, state, reads }
}

describe('read with readAsk', () => {
  it('asks once, reads the session on Allow, and a second read asks no second time', async () => {
    const { service, askRead } = setup({ answer: true })
    const first = await service.read('reader', { link: LINK }, { readAsk: true })
    expect(first.isError).toBe(false)
    expect(first.text).toContain('Target')
    expect(askRead).toHaveBeenCalledTimes(1)
    expect(askRead).toHaveBeenCalledWith('reader', TARGET, undefined)
    const second = await service.read('reader', { link: LINK }, { readAsk: true })
    expect(second.isError).toBe(false)
    expect(askRead).toHaveBeenCalledTimes(1)
  })

  it('Deny returns "The user did not allow reading that session." and a later read asks again', async () => {
    const { service, askRead } = setup({ answer: false })
    expect(await service.read('reader', { link: LINK }, { readAsk: true })).toEqual({ text: 'The user did not allow reading that session.', isError: true })
    await service.read('reader', { link: LINK }, { readAsk: true })
    expect(askRead).toHaveBeenCalledTimes(2)
  })

  it('wait_for_session takes the same path', async () => {
    const { service, askRead } = setup({ answer: false })
    expect(await service.wait('reader', { link: LINK }, undefined, { readAsk: true })).toEqual({ text: 'The user did not allow reading that session.', isError: true })
    expect(askRead).toHaveBeenCalledTimes(1)
  })

  it('a session that is gone is answered before any card', async () => {
    const { service, askRead, state } = setup()
    state.subjectGone = true
    expect(await service.read('reader', { link: LINK }, { readAsk: true })).toEqual({ text: 'That session no longer exists in Claunes.', isError: true })
    expect(askRead).not.toHaveBeenCalled()
  })

  it('a session that is not a Claunes session (imported, history) is answered as gone before any card', async () => {
    const { service, askRead, state } = setup()
    state.origin = 'external'
    expect(await service.read('reader', { link: LINK }, { readAsk: true })).toEqual({ text: 'That session no longer exists in Claunes.', isError: true })
    expect(await service.wait('reader', { link: LINK }, undefined, { readAsk: true })).toEqual({ text: 'That session no longer exists in Claunes.', isError: true })
    expect(askRead).not.toHaveBeenCalled()
  })

  it('the reader itself and a text that is no link ask no card', async () => {
    const { service, askRead } = setup()
    expect((await service.read('reader', { link: 'nope' }, { readAsk: true })).text).toMatch(/not a session link/)
    expect((await service.read(TARGET, { link: LINK }, { readAsk: true })).text).toBe('That link is this session itself.')
    expect(askRead).not.toHaveBeenCalled()
  })
})

describe('without readAsk', () => {
  it('the answer is still NO_ACCESS and no card is asked', async () => {
    const { service, askRead } = setup()
    const out = await service.read('reader', { link: LINK })
    expect(out.isError).toBe(true)
    expect(out.text).toMatch(/^This session has no access to that session\./)
    expect(askRead).not.toHaveBeenCalled()
  })

  it('a grant still reads with no card, with or without readAsk', async () => {
    const { service, askRead } = setup({ granted: true })
    expect((await service.read('reader', { link: LINK }, { readAsk: true })).isError).toBe(false)
    expect((await service.read('reader', { link: LINK })).isError).toBe(false)
    expect(askRead).not.toHaveBeenCalled()
  })

  it('without the askRead dep, readAsk gives NO_ACCESS', async () => {
    const { service } = setup({ withAsk: false })
    expect((await service.read('reader', { link: LINK }, { readAsk: true })).text).toMatch(/^This session has no access/)
  })
})
