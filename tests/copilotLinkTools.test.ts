import { describe, expect, it } from 'vitest'
import { copilotLinkTools, copilotModeWords, LINK_TOOLS_OFF_NOTICE, toToolResult, type CopilotLinks } from '../src/main/sessions/copilot/linkTools'

// Slice 83a, B2.2-B2.4, B3.1: the link tools of a Copilot session as SDK `tools`, and the words of the start card. Pure, no runtime.
function links(nest: boolean, result: { text: string; isError: boolean } = { text: 'T', isError: false }): { links: CopilotLinks; calls: Array<{ tool: string; args: unknown; signal: AbortSignal | undefined }> } {
  const calls: Array<{ tool: string; args: unknown; signal: AbortSignal | undefined }> = []
  return {
    calls,
    links: {
      nest,
      message: false,
      call: async (tool, args, signal) => {
        calls.push({ tool, args, signal })
        return result
      }
    }
  }
}
const tool = (tools: ReturnType<typeof copilotLinkTools>, name: string) => tools.find((t) => t.name === name)!

describe('copilotLinkTools', () => {
  it('gives read_session, wait_for_session and start_session with skipPermission and an object schema; nest false gives two', () => {
    const three = copilotLinkTools(links(true).links, () => new AbortController().signal)
    expect(three.map((t) => t.name)).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done']) // slice 175b: the space tools join the start
    for (const t of three) {
      expect(t.skipPermission).toBe(true)
      expect(t.parameters).toMatchObject({ type: 'object' })
      expect(t.description.length).toBeGreaterThan(10)
      expect(t).not.toHaveProperty('defer')
    }
    expect(copilotLinkTools(links(false).links, () => new AbortController().signal).map((t) => t.name)).toEqual(['read_session', 'wait_for_session'])
  })

  it('the read_session handler calls links.call with the link and a signal and returns a success result', async () => {
    const l = links(true)
    const out = await tool(copilotLinkTools(l.links, () => new AbortController().signal), 'read_session').handler({ link: 'dozer://session/x' }, {})
    expect(out).toEqual({ textResultForLlm: 'T', resultType: 'success' })
    expect(l.calls).toHaveLength(1)
    expect(l.calls[0]).toMatchObject({ tool: 'read_session', args: { link: 'dozer://session/x' } })
    expect(l.calls[0]!.signal).toBeInstanceOf(AbortSignal)
  })

  it('an isError result is a failure result with the text as error; a read_session without a link fails without calling', async () => {
    const l = links(true, { text: 'E', isError: true })
    const tools = copilotLinkTools(l.links, () => new AbortController().signal)
    expect(await tool(tools, 'read_session').handler({ link: 'dozer://session/x' }, {})).toEqual({ textResultForLlm: 'E', resultType: 'failure', error: 'E' })
    expect(await tool(tools, 'read_session').handler({}, {})).toEqual({ textResultForLlm: 'read_session needs a link as text.', resultType: 'failure', error: 'read_session needs a link as text.' })
    expect(l.calls).toHaveLength(1)
  })

  it('a throwing service is a failure result, never a throw', async () => {
    const boom = copilotLinkTools({ nest: true, message: false, call: async () => Promise.reject(new Error('boom')) }, () => new AbortController().signal)
    expect(await tool(boom, 'wait_for_session').handler({ link: 'l' }, {})).toEqual({ textResultForLlm: 'boom', resultType: 'failure', error: 'boom' })
    expect(await tool(boom, 'start_session').handler({ title: 'a' }, {})).toMatchObject({ resultType: 'failure', textResultForLlm: 'start_session needs a title and a prompt as text.' })
  })

  it('aborting the runner signal aborts the signal the call got; so does aborting invocation.signal', async () => {
    const runner = new AbortController()
    const a = links(true)
    await tool(copilotLinkTools(a.links, () => runner.signal), 'wait_for_session').handler({ link: 'l' }, {})
    expect(a.calls[0]!.signal!.aborted).toBe(false)
    runner.abort()
    expect(a.calls[0]!.signal!.aborted).toBe(true)

    const invocation = new AbortController()
    const b = links(true)
    await tool(copilotLinkTools(b.links, () => new AbortController().signal), 'wait_for_session').handler({ link: 'l' }, { signal: invocation.signal })
    expect(b.calls[0]!.signal!.aborted).toBe(false)
    invocation.abort()
    expect(b.calls[0]!.signal!.aborted).toBe(true)
  })

  it('a call after the runner signal was aborted starts aborted', async () => {
    const runner = new AbortController()
    runner.abort()
    const l = links(true)
    await tool(copilotLinkTools(l.links, () => runner.signal), 'wait_for_session').handler({ link: 'l' }, {})
    expect(l.calls[0]!.signal!.aborted).toBe(true)
  })
})

describe('toToolResult, copilotModeWords, the notice', () => {
  it('maps the codex answer shape', () => {
    expect(toToolResult({ contentItems: [{ type: 'inputText', text: 'ok' }], success: true })).toEqual({ textResultForLlm: 'ok', resultType: 'success' })
    expect(toToolResult({ contentItems: [{ type: 'inputText', text: 'no' }], success: false })).toEqual({ textResultForLlm: 'no', resultType: 'failure', error: 'no' })
  })

  it('names the Copilot modes as the mode menu does', () => {
    expect(['ask', 'acceptEdits', 'plan', 'autopilot', null, undefined].map((m) => copilotModeWords(m as never))).toEqual(['Ask before changes', 'Accept edits', 'Plan', 'Autopilot', 'Ask before changes', 'Ask before changes'])
  })

  it('the off notice text', () => {
    expect(LINK_TOOLS_OFF_NOTICE).toBe("Copilot could not load Dozer' session tools; links from this session are off.")
  })
})
