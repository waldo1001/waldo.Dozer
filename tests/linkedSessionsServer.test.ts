import { describe, expect, it } from 'vitest'
import { SPACE_TOOLS, linkHandlersOf, linkInstructions, linkServer } from '../src/main/sessionLinks/server'
import { LinkService, type LinkResult, type LinkServiceDeps } from '../src/main/sessionLinks/service'

// Slice 175a (B2, B5, T10, T11): the link server's tools, instructions and hints for linked sessions. Fake service only.

function fakeService() {
  const calls: Array<{ method: string; reader: string; input?: unknown }> = []
  const ok = (text: string): LinkResult => ({ text, isError: false })
  const service = {
    start: async (reader: string, input: unknown): Promise<LinkResult> => (calls.push({ method: 'start', reader, input }), ok('started')),
    listSpaces: async (reader: string): Promise<LinkResult> => (calls.push({ method: 'listSpaces', reader }), ok('spaces')),
    listProfiles: async (reader: string): Promise<LinkResult> => (calls.push({ method: 'listProfiles', reader }), ok('profiles'))
  } as unknown as LinkService
  return { service, calls }
}

type Registered = Record<string, { description?: string; inputSchema?: unknown; _meta?: Record<string, unknown> }>
const registered = (service: LinkService, opts: Parameters<typeof linkServer>[2]): Registered => (linkServer(service, 'r', opts) as unknown as { instance: { _registeredTools: Registered } }).instance._registeredTools
/** The field names of a tool's zod input, whichever zod shape the SDK keeps. */
function fields(tool: { inputSchema?: unknown }): { names: string[]; optional: (name: string) => boolean } {
  const schema = tool.inputSchema as { shape?: Record<string, { isOptional?: () => boolean }>; def?: { shape?: Record<string, { isOptional?: () => boolean }> }; _def?: { shape?: () => Record<string, { isOptional?: () => boolean }> } }
  const shape = schema.shape ?? schema.def?.shape ?? schema._def?.shape?.() ?? {}
  return { names: Object.keys(shape).sort(), optional: (name) => shape[name]?.isOptional?.() === true }
}

describe('the instructions (B5.1, T10)', () => {
  it('with nest and message they steer away from SendMessage and ListAgents and ask the user about the space', () => {
    const text = linkInstructions({ nest: true, message: true })
    expect(text).toContain('never SendMessage or ListAgents')
    expect(text).toContain('AskUserQuestion')
    expect(text.startsWith("A link like dozer://session/<id> in the user's message names another Dozer session; use these dozer-links tools for it, never SendMessage or ListAgents.")).toBe(true)
    expect(text).toContain('with a space from list_spaces to start a fresh linked session there; when more than one space could fit, ask the user with AskUserQuestion first.')
  })

  it('a scheduled run keeps its sentence about waiting for nested sessions', () => {
    const text = linkInstructions({ nest: true, message: true, schedule: { create: false, update: true, report: true } })
    expect(text).toContain('This is a scheduled run: wait for your nested sessions with wait_for_session, then call report_run before you finish.')
    expect(text).toContain('Use list_sessions to find open sessions and send_to_session to send one a message.')
  })
})

describe('the tools (B2.1, B5.2 to B5.5, T10, T11)', () => {
  it('start_session has optional space, profile and computer beside title and prompt', () => {
    const { service } = fakeService()
    const start = registered(service, { nest: true, message: true }).start_session!
    const f = fields(start)
    expect(f.names).toEqual(['computer', 'profile', 'prompt', 'space', 'title'])
    expect(f.optional('computer')).toBe(true)
    expect(f.optional('space')).toBe(true)
    expect(f.optional('profile')).toBe(true)
    expect(f.optional('title')).toBe(false)
    expect(f.optional('prompt')).toBe(false)
  })

  it('the descriptions are the B5 texts', () => {
    const { service } = fakeService()
    const tools = registered(service, { nest: true, message: true })
    expect(tools.start_session!.description).toBe(
      'Start a Dozer session for a task. Without space: a nested session in this folder, shown under this one, on this profile or on the profile you name (from list_profiles); you get a message when its task ends. With space (a path from list_spaces) and optionally profile (from list_profiles): a linked session, its own session in that space, in Auto mode when this session is in Auto, else in default mode; no message when it ends, wait for it only if you need its result. When more than one space could fit, ask the user with AskUserQuestion first. The user may have to approve it first. Returns its link at once. With computer (a name from list_spaces) and space: a linked session on that computer.'
    )
    expect(tools.list_spaces!.description).toBe('List the user\'s spaces (folders with sessions): name, path and the profile a session there would use. Take the space for start_session from here. With computer: those of that computer.')
    expect(tools.list_profiles!.description).toBe('List the Claude profiles a nested or linked session can use, with their account. With computer: those of that computer.')
  })

  it('list_spaces and list_profiles exist only with nest, and so does the handler', () => {
    const { service } = fakeService()
    expect(Object.keys(registered(service, { nest: true })).sort()).toEqual(['list_profiles', 'list_spaces', 'mark_session_done', 'read_session', 'start_session', 'wait_for_session'])
    expect(Object.keys(registered(service, { nest: false, message: true })).sort()).toEqual(['list_sessions', 'read_session', 'send_to_session', 'wait_for_session'])
    const off = linkHandlersOf(linkServer(service, 'r', { nest: false }))!
    expect(off.listSpaces).toBeUndefined()
    expect(off.listProfiles).toBeUndefined()
    const on = linkHandlersOf(linkServer(service, 'r', { nest: true }))!
    expect(on.listSpaces).toBeTypeOf('function')
    expect(on.listProfiles).toBeTypeOf('function')
  })

  it('the handlers pass the reader of the build and the new inputs to the service', async () => {
    const { service, calls } = fakeService()
    const h = linkHandlersOf(linkServer(service, 'r', { nest: true }))!
    await h.start!({ title: 'T', prompt: 'P', space: '/s', profile: 'Test-X', reader: 'other' })
    expect(calls[0]).toEqual({ method: 'start', reader: 'r', input: { title: 'T', prompt: 'P', space: '/s', profile: 'Test-X' } })
    await h.listSpaces!()
    await h.listProfiles!()
    expect(calls.slice(1)).toEqual([
      { method: 'listSpaces', reader: 'r' },
      { method: 'listProfiles', reader: 'r' }
    ])
  })

  it('the search hints are the B5.5 texts (T11)', () => {
    const { service } = fakeService()
    const hint = (name: string): unknown => registered(service, { nest: true, message: true })[name]!._meta?.['anthropic/searchHint']
    expect(hint('start_session')).toBe('dozer nested linked session start space')
    expect(hint('send_to_session')).toBe('dozer message link session send dozer://')
    expect(hint('list_sessions')).toBe('dozer list find open sessions link')
    expect(hint('list_spaces')).toBe('dozer list spaces folders linked session')
    expect(hint('list_profiles')).toBe('dozer list profiles linked session')
  })

  it('SPACE_TOOLS names the two tools', () => {
    expect(SPACE_TOOLS).toEqual(['mcp__dozer-links__list_spaces', 'mcp__dozer-links__list_profiles'])
  })
})

describe('the service routes start_session (B2.2 to B2.5)', () => {
  function service() {
    const calls: string[] = []
    const ok = (text: string): Promise<LinkResult> => Promise.resolve({ text, isError: false })
    const deps = {
      startNested: (_id: string, input: unknown) => (calls.push(`nested ${JSON.stringify(input)}`), ok('nested')),
      startLinked: (_id: string, input: unknown) => (calls.push(`linked ${JSON.stringify(input)}`), ok('linked')),
      listSpaces: () => ok('spaces'),
      listProfiles: () => ok('profiles')
    } as unknown as LinkServiceDeps
    return { svc: new LinkService(deps), calls }
  }

  it('no space and no profile (absent or empty) is the nested path', async () => {
    const { svc, calls } = service()
    expect((await svc.start('r', { title: 'T', prompt: 'P' })).text).toBe('nested')
    expect((await svc.start('r', { title: 'T', prompt: 'P', space: '', profile: '' })).text).toBe('nested')
    expect(calls).toEqual(['nested {"title":"T","prompt":"P"}', 'nested {"title":"T","prompt":"P"}'])
  })

  it('a profile without a space is the nested path with the profile (slice 262b)', async () => {
    const { svc, calls } = service()
    expect((await svc.start('r', { title: 'T', prompt: 'P', profile: 'Test-X' })).text).toBe('nested')
    expect(calls).toEqual(['nested {"title":"T","prompt":"P","profile":"Test-X"}'])
  })

  it('a space is the linked path, with the profile when given', async () => {
    const { svc, calls } = service()
    expect((await svc.start('r', { title: 'T', prompt: 'P', space: '/s', profile: 'Test-X' })).text).toBe('linked')
    expect(calls).toEqual(['linked {"title":"T","prompt":"P","space":"/s","profile":"Test-X"}'])
  })

  it('without the linked port a space is refused', async () => {
    const svc = new LinkService({ startNested: async () => ({ text: 'n', isError: false }) } as unknown as LinkServiceDeps)
    expect(await svc.start('r', { title: 'T', prompt: 'P', space: '/s' })).toEqual({ text: 'Linked sessions are not available.', isError: true })
  })
})
