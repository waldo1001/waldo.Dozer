import { describe, expect, it } from 'vitest'
import { LINK_SERVER, NEST_TOOL, linkHandlersOf, linkServer } from '../src/main/sessionLinks/server'
import type { LinkResult, LinkService } from '../src/main/sessionLinks/service'

function fakeService() {
  const calls: Array<{ reader: string; input: unknown; signal?: AbortSignal }> = []
  const service = {
    start: async (reader: string, input: unknown, signal?: AbortSignal): Promise<LinkResult> => {
      calls.push({ reader, input, signal })
      return { text: 'started', isError: false }
    }
  } as unknown as LinkService
  return { service, calls }
}

describe('start_session on the link server (slice 62, B2-B4)', () => {
  it('names the tool', () => {
    expect(NEST_TOOL).toBe('mcp__dozer-links__start_session')
    expect(NEST_TOOL).toBe(`mcp__${LINK_SERVER}__start_session`)
  })

  it('with nest: true the start handler calls service.start with the reader of the build, whatever the input holds', async () => {
    const { service, calls } = fakeService()
    const handlers = linkHandlersOf(linkServer(service, 'p', { nest: true }))!
    expect(handlers.start).toBeTypeOf('function')
    const signal = new AbortController().signal
    const out = await handlers.start!({ title: 'T', prompt: 'P', readerId: 'other', reader: 'other', parentId: 'other' }, signal)
    expect(out).toEqual({ text: 'started', isError: false })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.reader).toBe('p')
    expect(calls[0]!.input).toMatchObject({ title: 'T', prompt: 'P' })
    expect(calls[0]!.signal).toBe(signal)
  })

  it('with nest: false and with no options there is no start handler', () => {
    const { service } = fakeService()
    expect(linkHandlersOf(linkServer(service, 'p', { nest: false }))!.start).toBeUndefined()
    expect(linkHandlersOf(linkServer(service, 'p'))!.start).toBeUndefined()
  })

  it('the server instruction and the tool list carry the new sentence only with nest', () => {
    const { service } = fakeService()
    const instance = (opts?: { nest: boolean }) => (linkServer(service, 'p', opts) as unknown as { instance: { _registeredTools: Record<string, { description?: string }> } }).instance
    const withNest = instance({ nest: true })._registeredTools
    expect(Object.keys(withNest).sort()).toEqual(['list_profiles', 'list_spaces', 'mark_session_done', 'read_session', 'start_session', 'wait_for_session'])
    expect(withNest['start_session']!.description).toBe(
      'Start a Dozer session for a task. Without space: a nested session in this folder, shown under this one, on this profile or on the profile you name (from list_profiles); you get a message when its task ends. With space (a path from list_spaces) and optionally profile (from list_profiles): a linked session, its own session in that space, in Auto mode when this session is in Auto, else in default mode; no message when it ends, wait for it only if you need its result. When more than one space could fit, ask the user with AskUserQuestion first. The user may have to approve it first. Returns its link at once. With computer (a name from list_spaces) and space: a linked session on that computer.'
    )
    expect(Object.keys(instance({ nest: false })._registeredTools).sort()).toEqual(['read_session', 'wait_for_session'])
  })

  it('the instruction is the same exact text for every launch', () => {
    const { service } = fakeService()
    const text =
      "A link like dozer://session/<id> in the user's message names another Dozer session; use these dozer-links tools for it, never SendMessage or ListAgents. A link that ends in @<computer> names a session on another computer; use the link exactly as given. Use read_session to see it and wait_for_session to wait for it. Read-only. Use start_session when the user asks to do something in a nested session, or with a space from list_spaces to start a fresh linked session there; when more than one space could fit, ask the user with AskUserQuestion first."
    for (const opts of [{ nest: true }, { nest: false }, undefined]) {
      const server = (linkServer(service, 'p', opts) as unknown as { instance: { server: { _instructions?: string } } }).instance.server
      expect(server._instructions).toBe(opts?.nest ? `${text} Use mark_session_done on a nested or linked session you started once its work is finished.` : text)
    }
  })
})
