import { describe, expect, it } from 'vitest'
import { LINK_SERVER, MESSAGE_TOOLS, linkHandlersOf, linkInstructions, linkServer } from '../src/main/sessionLinks/server'
import { LinkService, type LinkResult } from '../src/main/sessionLinks/service'

// Slice 121a (B3): the two tools on the link server and the service that forwards them.

const SENTENCE = ' Use list_sessions to find open sessions and send_to_session to send one a message.'

function fakeService() {
  const calls: Array<{ kind: string; reader: string; input?: unknown; signal?: AbortSignal }> = []
  const service = {
    send: async (reader: string, input: unknown, signal?: AbortSignal): Promise<LinkResult> => {
      calls.push({ kind: 'send', reader, input, signal })
      return { text: 'sent', isError: false }
    },
    list: async (reader: string): Promise<LinkResult> => {
      calls.push({ kind: 'list', reader })
      return { text: 'listed', isError: false }
    }
  } as unknown as LinkService
  return { service, calls }
}

describe('the message tools on the link server (B3)', () => {
  it('names the tools', () => {
    expect(MESSAGE_TOOLS).toEqual([`mcp__${LINK_SERVER}__send_to_session`, `mcp__${LINK_SERVER}__list_sessions`])
  })

  it('T6: with message: true the handlers call the service with the reader of the build; the instructions end with the B3.4 sentence', async () => {
    const { service, calls } = fakeService()
    const handlers = linkHandlersOf(linkServer(service, 'r', { nest: false, message: true }))!
    expect(handlers.send).toBeTypeOf('function')
    expect(handlers.list).toBeTypeOf('function')
    const signal = new AbortController().signal
    expect(await handlers.send!({ link: 'dozer://x', message: 'hi', readerId: 'other' }, signal)).toEqual({ text: 'sent', isError: false })
    expect(await handlers.list!()).toEqual({ text: 'listed', isError: false })
    expect(calls[0]).toMatchObject({ kind: 'send', reader: 'r', input: { link: 'dozer://x', message: 'hi' } })
    expect(calls[0]!.signal).toBe(signal)
    expect(calls[1]).toMatchObject({ kind: 'list', reader: 'r' })
    expect(linkInstructions({ nest: false, message: true }).endsWith(SENTENCE)).toBe(true)
  })

  it('with message false or missing neither handler exists and the sentence is absent', () => {
    const { service } = fakeService()
    for (const opts of [{ nest: false, message: false }, { nest: false }, { nest: true }]) {
      const handlers = linkHandlersOf(linkServer(service, 'r', opts))!
      expect(handlers.send).toBeUndefined()
      expect(handlers.list).toBeUndefined()
      expect(linkInstructions(opts)).not.toContain('send_to_session')
    }
  })

  it('the tools and their descriptions', () => {
    const { service } = fakeService()
    const tools = (linkServer(service, 'r', { nest: true, message: true }) as unknown as { instance: { _registeredTools: Record<string, { description?: string }> } }).instance._registeredTools
    expect(Object.keys(tools).sort()).toEqual(['list_profiles', 'list_sessions', 'list_spaces', 'mark_session_done', 'read_session', 'send_to_session', 'start_session', 'wait_for_session'])
    expect(tools['send_to_session']!.description).toBe(
      'Send a message into another Dozer session, given by its dozer://session/ link: a nested session you started, or one found with list_sessions. It arrives like a message typed there. The user may have to approve it first. You get a message when the turn it starts ends. A link ending in @<computer> is a session on another computer.'
    )
    expect(tools['list_sessions']!.description).toBe('List the open Dozer sessions on this computer and on every connected computer: title, link, status, account, provider and folder. Use it to find a session to send to. It gives no access to read them.')
  })

  it('the sentence comes after the schedule sentence and before the Chrome note', () => {
    const text = linkInstructions({ nest: true, message: true, schedule: { create: true, update: false, report: false }, chrome: 'off' })
    const schedule = text.indexOf('Use schedule_prompt')
    const message = text.indexOf('Use list_sessions')
    const chrome = text.indexOf('Chrome')
    expect(schedule).toBeGreaterThan(-1)
    expect(message).toBeGreaterThan(schedule)
    expect(chrome).toBeGreaterThan(message)
  })
})

describe('LinkService send and list (B3.6)', () => {
  const service = new LinkService({
    grants: { has: () => false, add: () => false, copy: () => undefined } as never,
    subject: () => undefined,
    chain: (id) => [id],
    loadEvents: async () => [],
    readerBusy: () => false,
    now: () => 0,
    sleep: async () => undefined
  })

  it('T7: without deps.sendMessage and deps.listSessions both refuse', async () => {
    expect(await service.send('r', { link: 'x', message: 'y' })).toEqual({ text: 'Messages between sessions are not available.', isError: true })
    expect(await service.list('r')).toEqual({ text: 'Messages between sessions are not available.', isError: true })
  })

  it('with the deps it forwards', async () => {
    const wired = new LinkService({
      grants: { has: () => false, add: () => false, copy: () => undefined } as never,
      subject: () => undefined,
      chain: (id) => [id],
      loadEvents: async () => [],
      readerBusy: () => false,
      now: () => 0,
      sleep: async () => undefined,
      sendMessage: async (sender, input) => ({ text: `${sender}:${input.message}`, isError: false }),
      listSessions: async (reader) => ({ text: `list ${reader}`, isError: false })
    })
    expect(await wired.send('s', { link: 'l', message: 'm' })).toEqual({ text: 's:m', isError: false })
    expect(await wired.list('s')).toEqual({ text: 'list s', isError: false })
  })
})
