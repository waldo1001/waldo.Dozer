import { describe, expect, it, vi } from 'vitest'
import { startOperatorConversationOnHost } from '../src/main/remote/operators'
import { summary } from './overviewHelpers'

/** Slice 215a (B4): a conversation on another Mac goes over the start dialog's full connection. */
function deps(over: Partial<Parameters<typeof startOperatorConversationOnHost>[0]> = {}) {
  const calls: string[] = []
  const call = vi.fn(async (hostId: string, channel: string, args: unknown[]) => {
    calls.push(`call ${hostId} ${channel} ${JSON.stringify(args)}`)
    return summary({ id: 'new1' })
  })
  const d = {
    showsHost: () => false,
    open: vi.fn(async (hostId: string) => void calls.push(`open ${hostId}`)),
    call,
    end: vi.fn(() => void calls.push('end')),
    ...over
  }
  return { d, calls }
}

describe('startOperatorConversationOnHost (215a, B4)', () => {
  it('opens, calls operators:startConversation with an empty request, then ends', async () => {
    const { d, calls } = deps()
    const result = await startOperatorConversationOnHost(d, 'h1', 'o1', undefined)
    expect(result).toMatchObject({ id: 'new1' })
    expect(calls).toEqual(['open h1', 'call h1 operators:startConversation ["o1",{}]', 'end'])
  })

  it('passes the first message on', async () => {
    const { d, calls } = deps()
    await startOperatorConversationOnHost(d, 'h1', 'o1', { firstMessage: 'hi' })
    expect(calls[1]).toBe('call h1 operators:startConversation ["o1",{"firstMessage":"hi"}]')
  })

  it('a rejected call still ends the dialog and rejects with the text of the host', async () => {
    const { d, calls } = deps({ call: async () => Promise.reject(new Error('Operator is removed.')) })
    await expect(startOperatorConversationOnHost(d, 'h1', 'o1', undefined)).rejects.toThrow('Operator is removed.')
    expect(calls).toEqual(['open h1', 'end'])
  })

  it('a rejected open ends the dialog too and rejects', async () => {
    const { d, calls } = deps({ open: async () => Promise.reject(new Error('Mini is not reachable.')) })
    await expect(startOperatorConversationOnHost(d, 'h1', 'o1', undefined)).rejects.toThrow('Mini is not reachable.')
    expect(calls).toEqual(['end'])
  })

  it('while the window shows a host: Switch back to this Mac first., nothing opened', async () => {
    const { d, calls } = deps({ showsHost: () => true })
    await expect(startOperatorConversationOnHost(d, 'h1', 'o1', undefined)).rejects.toThrow('Switch back to this Mac first.')
    expect(calls).toEqual([])
  })

  it('a non-string operator id is Unknown operator., a non-string host id is Unknown host.', async () => {
    const { d, calls } = deps()
    await expect(startOperatorConversationOnHost(d, 'h1', 7, undefined)).rejects.toThrow('Unknown operator.')
    await expect(startOperatorConversationOnHost(d, 'h1', '', undefined)).rejects.toThrow('Unknown operator.')
    await expect(startOperatorConversationOnHost(d, null, 'o1', undefined)).rejects.toThrow('Unknown host.')
    await expect(startOperatorConversationOnHost(d, '', 'o1', undefined)).rejects.toThrow('Unknown host.')
    expect(calls).toEqual([])
  })

  it('a request that is not an object with a string firstMessage is refused', async () => {
    const { d, calls } = deps()
    await expect(startOperatorConversationOnHost(d, 'h1', 'o1', { firstMessage: 5 })).rejects.toThrow('Unknown request.')
    await expect(startOperatorConversationOnHost(d, 'h1', 'o1', 'hi')).rejects.toThrow('Unknown request.')
    expect(calls).toEqual([])
  })
})
