import { describe, expect, it } from 'vitest'
import { LINK_SERVER, LINK_TOOLS, linkHandlersOf, linkServer } from '../src/main/sessionLinks/server'
import type { LinkResult, LinkService } from '../src/main/sessionLinks/service'

function fakeService() {
  const calls: Array<{ method: string; reader: string; input: unknown; signal?: AbortSignal }> = []
  const service = {
    read: async (reader: string, input: unknown): Promise<LinkResult> => {
      calls.push({ method: 'read', reader, input })
      return { text: 'read ok', isError: false }
    },
    wait: async (reader: string, input: unknown, signal?: AbortSignal): Promise<LinkResult> => {
      calls.push({ method: 'wait', reader, input, signal })
      return { text: 'refused', isError: true }
    }
  } as unknown as LinkService
  return { service, calls }
}

describe('linkServer (B15-B18)', () => {
  it('names the server and the two tools', () => {
    expect(LINK_SERVER).toBe('claunes-links')
    expect(LINK_TOOLS).toEqual(['mcp__claunes-links__read_session', 'mcp__claunes-links__wait_for_session'])
    expect(LINK_TOOLS).toEqual([`mcp__${LINK_SERVER}__read_session`, `mcp__${LINK_SERVER}__wait_for_session`])
  })

  it('is an sdk server with an instance', () => {
    const { service } = fakeService()
    const server = linkServer(service, 'r') as unknown as { type: string; name: string; instance: unknown }
    expect(server.type).toBe('sdk')
    expect(server.name).toBe(LINK_SERVER)
    expect(server.instance).toBeTruthy()
  })

  it('read calls the service with the reader fixed at build time, whatever the input holds', async () => {
    const { service, calls } = fakeService()
    const handlers = linkHandlersOf(linkServer(service, 'reader-1'))!
    expect(handlers).toBeDefined()
    const out = await handlers.read({ link: 'claunes://session/x', entry: 3, readerId: 'someone-else', reader: 'other', sessionId: 'other' })
    expect(out).toEqual({ text: 'read ok', isError: false })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.reader).toBe('reader-1')
    expect(calls[0]!.input).toMatchObject({ link: 'claunes://session/x', entry: 3 })
  })

  it('wait calls the service with the reader and passes the result on', async () => {
    const { service, calls } = fakeService()
    const handlers = linkHandlersOf(linkServer(service, 'reader-2'))!
    expect(await handlers.wait({ link: 'claunes://session/y' })).toEqual({ text: 'refused', isError: true })
    expect(calls[0]).toMatchObject({ method: 'wait', reader: 'reader-2' })
  })

  it('each server has its own reader', async () => {
    const { service, calls } = fakeService()
    const one = linkServer(service, 'one')
    const two = linkServer(service, 'two')
    await linkHandlersOf(one)!.read({ link: 'x' })
    await linkHandlersOf(two)!.read({ link: 'x' })
    expect(calls.map((c) => c.reader)).toEqual(['one', 'two'])
  })

  it('linkHandlersOf is undefined for anything else', () => {
    expect(linkHandlersOf(undefined)).toBeUndefined()
    expect(linkHandlersOf({})).toBeUndefined()
    expect(linkHandlersOf('x')).toBeUndefined()
  })
})
