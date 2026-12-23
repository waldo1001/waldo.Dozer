import { describe, expect, it } from 'vitest'
import { LINK_TOOL_NAMES, answerToolCall, linkInstruction, linkToolSpecs } from '../src/main/sessions/codex/linkTools'
import { renderRead, renderWait, type LinkSubject } from '../src/main/sessionLinks/view'
import { renderNotSent } from '../src/main/nested/notice'
import { translateItem } from '../src/main/sessions/codex/translate'
import type { ChatEvent } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

// Slice 78a, B2: Dozer' link tools as Codex dynamic tools ([not verified live], CODEX-FACTS). Pure: no process, no fake.
const deps = (over: Partial<Parameters<typeof answerToolCall>[1]> = {}): Parameters<typeof answerToolCall>[1] => ({
  read: async () => ({ text: 'read text', isError: false }),
  wait: async () => ({ text: 'wait text', isError: false }),
  start: async () => ({ text: 'start text', isError: false }),
  send: async () => ({ text: 'send text', isError: false }),
  list: async () => ({ text: 'list text', isError: false }),
  ...over
})
const call = (tool: string, args: unknown) => ({ threadId: 't', turnId: 'u', callId: 'c', namespace: null, tool, arguments: args })

describe('linkToolSpecs and linkInstruction', () => {
  it('nest: true has the three tools with object schemas; nest: false has two', () => {
    const three = linkToolSpecs({ nest: true })
    expect(three.map((s) => s.name)).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done']) // slice 175b: the space tools join the start
    expect(LINK_TOOL_NAMES).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions'])
    for (const spec of three) {
      expect(spec).toMatchObject({ type: 'function', inputSchema: { type: 'object' } })
      expect(spec.description.length).toBeGreaterThan(20)
    }
    expect(linkToolSpecs({ nest: false }).map((s) => s.name)).toEqual(['read_session', 'wait_for_session'])
    expect((three[0]!.inputSchema as { required: string[] }).required).toEqual(['link'])
    expect((three[2]!.inputSchema as { required: string[] }).required).toEqual(['title', 'prompt'])
  })

  it('the instruction names the link form; start_session only when nesting is on', () => {
    expect(linkInstruction({ nest: true })).toContain('dozer://session/<id>')
    expect(linkInstruction({ nest: true })).toContain('start_session')
    expect(linkInstruction({ nest: false })).toContain('wait_for_session')
    expect(linkInstruction({ nest: false })).not.toContain('start_session')
  })
})

describe('answerToolCall (B2.2)', () => {
  it('read_session calls read with the link and the cursor and answers one inputText', async () => {
    const seen: unknown[] = []
    const out = await answerToolCall(call('read_session', { link: 'dozer://session/x', after: 3 }), deps({ read: async (link, opts) => (seen.push([link, opts]), { text: 'the read', isError: false }) }))
    expect(out).toEqual({ contentItems: [{ type: 'inputText', text: 'the read' }], success: true })
    expect(seen).toEqual([['dozer://session/x', { after: 3 }]])
  })

  it('an error answer gives success: false', async () => {
    const out = await answerToolCall(call('read_session', { link: 'dozer://session/x' }), deps({ read: async () => ({ text: 'no access', isError: true }) }))
    expect(out).toEqual({ contentItems: [{ type: 'inputText', text: 'no access' }], success: false })
  })

  it('wait_for_session and start_session call their deps', async () => {
    expect(await answerToolCall(call('wait_for_session', { link: 'dozer://session/y' }), deps())).toEqual({ contentItems: [{ type: 'inputText', text: 'wait text' }], success: true })
    const started: unknown[] = []
    const out = await answerToolCall(call('start_session', { title: 'Fix', prompt: 'do it' }), deps({ start: async (t, p) => (started.push([t, p]), { text: 'started', isError: false }) }))
    expect(out).toEqual({ contentItems: [{ type: 'inputText', text: 'started' }], success: true })
    expect(started).toEqual([['Fix', 'do it']])
  })

  it('an unknown tool answers the B2.2 text', async () => {
    expect(await answerToolCall(call('rm_rf', {}), deps())).toEqual({ contentItems: [{ type: 'inputText', text: 'Dozer has no tool rm_rf.' }], success: false })
  })

  it('arguments of the wrong shape are an error answer, and a throwing dep too, never a throw', async () => {
    const bad = await answerToolCall(call('read_session', { link: 42 }), deps())
    expect(bad.success).toBe(false)
    expect(bad.contentItems[0]!.text).toContain('link')
    const noStart = await answerToolCall(call('start_session', { title: 'x' }), deps())
    expect(noStart.success).toBe(false)
    const boom = await answerToolCall(call('wait_for_session', { link: 'dozer://session/y' }), deps({ wait: async () => Promise.reject(new Error('kaput')) }))
    expect(boom).toEqual({ contentItems: [{ type: 'inputText', text: 'kaput' }], success: false })
  })
})

describe('B2.5: a dynamicToolCall item', () => {
  const item = (extra: Record<string, unknown>) => ({ type: 'dynamicToolCall', id: 'dt-1', namespace: null, tool: 'read_session', arguments: { link: 'dozer://session/x' }, status: 'inProgress', contentItems: null, success: null, ...extra })

  it('started shows a DozerLink tool use with the tool and the link', () => {
    expect(translateItem(item({}) as never, 'started')).toMatchObject([{ type: 'assistant_message', messageId: 'dt-1', blocks: [{ type: 'tool_use', id: 'dt-1', name: 'DozerLink', input: { tool: 'read_session', link: 'dozer://session/x' } }] }])
    const nested = translateItem(item({ tool: 'start_session', arguments: { title: 'Fix', prompt: 'a'.repeat(900) } }) as never, 'started')
    expect(nested[0]).toMatchObject({ blocks: [{ input: { tool: 'start_session', title: 'Fix' } }] })
    expect(JSON.stringify(nested[0])).not.toContain('aaaa') // the prompt is not part of the card input
  })

  it('completed gives the result text cut to 2,000 characters; success false is an error', () => {
    const ok = translateItem(item({ status: 'completed', success: true, contentItems: [{ type: 'inputText', text: 'x'.repeat(5000) }] }) as never, 'completed')
    expect(ok).toHaveLength(1)
    expect(ok[0]).toMatchObject({ type: 'tool_result', toolUseId: 'dt-1', isError: false })
    expect((ok[0] as { content: string }).content).toHaveLength(2000)
    const failed = translateItem(item({ status: 'completed', success: false, contentItems: [{ type: 'inputText', text: 'no access' }] }) as never, 'completed')
    expect(failed[0]).toMatchObject({ type: 'tool_result', content: 'no access', isError: true })
  })

  it('a link longer than 300 characters is cut in the card input', () => {
    const out = translateItem(item({ arguments: { link: 'dozer://session/' + 'b'.repeat(500) } }) as never, 'started')
    const input = (out[0] as unknown as { blocks: Array<{ input: { link: string } }> }).blocks[0]!.input
    expect(input.link).toHaveLength(300)
  })
})

describe('B1.2: the read view names the provider', () => {
  const AT = '2026-11-16T10:00:00.000Z'
  const subject = (provider?: 'codex' | 'claude'): LinkSubject => ({ summary: summary({ id: '0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708', title: 'T', accountId: 'x1', projectPath: '/w', status: 'idle', turns: 1 }), accountLabel: 'Test-Codex', pending: [], runningSubagents: 0, continuedAs: null, ...(provider ? { provider } : {}) })
  const log: ChatEvent[] = [
    { type: 'user_message', id: 'u1', text: 'hi', attachments: [], at: AT },
    { type: 'assistant_message', messageId: 'm1', blocks: [{ type: 'text', text: 'the answer' }], model: 'm', at: AT },
    { type: 'codex_picture', itemId: 'p1', bytes: 10, width: 1, height: 1, prompt: 'A fox\nin snow', at: AT },
    { type: 'codex_picture', itemId: 'p2', bytes: 10, width: 1, height: 1, prompt: null, at: AT },
    { type: 'text_delta', messageId: 'm2', blockIndex: 0, text: 'half a sent' }
  ]
  const read = (provider?: 'codex' | 'claude'): string => {
    const out = renderRead(subject(provider), log, {})
    if ('error' in out) throw new Error(out.error)
    return out.text
  }

  it('a Codex session reads Codex:, Codex (still writing): and Provider: Codex, with Picture lines', () => {
    const text = read('codex')
    expect(text).toContain('Provider: Codex')
    expect(text).toContain('Codex: the answer')
    expect(text).toContain('Codex (still writing): half a sent')
    expect(text).toContain('Picture: A fox in snow')
    expect(text).toContain('Picture: no prompt')
    expect(text).not.toContain('Claude')
  })

  it('a Claude session keeps Claude: and says Provider: Claude; an absent provider reads as Claude', () => {
    for (const provider of ['claude', undefined] as const) {
      const text = read(provider)
      expect(text).toContain('Provider: Claude')
      expect(text).toContain('Claude: the answer')
      expect(text).not.toContain('Codex:')
    }
  })

  it('wait says Last from Codex: for a Codex session', () => {
    expect(renderWait(subject('codex'), log, 'the session finished its turn')).toContain('Last from Codex: the answer')
    expect(renderWait(subject('claude'), log, 'x')).toContain('Last from Claude: the answer')
  })

  it('the not-sent notice names the provider of the parent', () => {
    expect(renderNotSent('Fix', 'finished', 'interrupted', true, 'Codex')).toBe('Nested session "Fix" finished. Not sent to Codex: this session is stopped.')
    expect(renderNotSent('Fix', 'finished', 'error', true)).toBe('Nested session "Fix" finished. Not sent to Claude: this session is failed.')
  })
})
