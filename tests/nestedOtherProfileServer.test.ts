import { describe, expect, it } from 'vitest'
import { linkServer } from '../src/main/sessionLinks/server'
import { LinkService, type LinkResult, type LinkServiceDeps } from '../src/main/sessionLinks/service'

// Slice 262b (B5.1, B5.8, T19): the service routes a profile without a space to the nested start; the tool texts say so.

describe('start with a profile and no space (B5.1)', () => {
  it('calls startNested with that profile', async () => {
    const calls: Array<{ reader: string; input: unknown }> = []
    const deps = { startNested: async (reader: string, input: unknown): Promise<LinkResult> => (calls.push({ reader, input }), { text: 'nested', isError: false }) } as unknown as LinkServiceDeps
    expect(await new LinkService(deps).start('r', { title: 'T', prompt: 'P', profile: 'Test-X' })).toEqual({ text: 'nested', isError: false })
    expect(calls).toEqual([{ reader: 'r', input: { title: 'T', prompt: 'P', profile: 'Test-X' } }])
  })

  it('without the nested port it says so', async () => {
    const out = await new LinkService({} as unknown as LinkServiceDeps).start('r', { title: 'T', prompt: 'P', profile: 'Test-X' })
    expect(out).toEqual({ text: 'Nested sessions are not available.', isError: true })
  })
})

describe('the tool descriptions (B5.8)', () => {
  const tools = (linkServer({} as unknown as LinkService, 'r', { nest: true }) as unknown as { instance: { _registeredTools: Record<string, { description?: string }> } }).instance._registeredTools

  it('start_session and list_profiles have the B5.8 texts', () => {
    expect(tools.start_session!.description).toBe(
      'Start a Dozer session for a task. Without space: a nested session in this folder, shown under this one, on this profile or on the profile you name (from list_profiles); you get a message when its task ends. With space (a path from list_spaces) and optionally profile (from list_profiles): a linked session, its own session in that space, in Auto mode when this session is in Auto, else in default mode; no message when it ends, wait for it only if you need its result. When more than one space could fit, ask the user with AskUserQuestion first. The user may have to approve it first. Returns its link at once. With computer (a name from list_spaces) and space: a linked session on that computer.'
    )
    expect(tools.list_profiles!.description).toBe('List the Claude profiles a nested or linked session can use, with their account. With computer: those of that computer.')
  })
})
