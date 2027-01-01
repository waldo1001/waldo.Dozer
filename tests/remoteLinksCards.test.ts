import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { dozerToolCard } from '../src/renderer/src/chat/dozerToolCard'
import { PermissionCard } from '../src/renderer/src/chat/PermissionCard'
import type { PermissionAnswer, PermissionRequest } from '../src/shared/contracts'

// Slice 258h (B11.1): the cards of a send and of a start on another computer name it.
const SEND = 'mcp__dozer-links__send_to_session'
const STARTS = ['mcp__dozer-links__start_session', 'mcp__dozer-assistant__start_session', 'mcp__dozer-operator__start_in_space']

describe('dozerToolCard with a computer (B11.1)', () => {
  it('the send card reads send a message to "<title>" on <computer>, the answered line with a capital', () => {
    expect(dozerToolCard(SEND, { title: 'T', computer: 'Mini' })).toEqual({ action: 'send a message to "T" on Mini', answered: 'Send a message to "T" on Mini' })
  })

  it('every start card reads start the linked session "<title>" on <computer>', () => {
    for (const tool of STARTS) expect(dozerToolCard(tool, { title: ' T ', computer: 'Mini' })).toEqual({ action: 'start the linked session "T" on Mini', answered: 'Start the linked session "T" on Mini' })
    expect(dozerToolCard(STARTS[0]!, { computer: 'Mini' })?.action).toBe('start the linked session on Mini')
  })

  it('without a computer every card reads as before; a computer that is no text is no computer', () => {
    expect(dozerToolCard(SEND, { title: 'T' })?.action).toBe('send a message to "T"')
    expect(dozerToolCard(STARTS[0]!, { title: 'T', computer: '' })?.action).toBe('start a nested session "T"')
    expect(dozerToolCard(STARTS[1]!, { title: 'T' })?.action).toBe('start a session in a space')
    expect(dozerToolCard(STARTS[2]!, { title: 'T', computer: 5 })?.action).toBe('start a session in a space')
  })

  it('a name with line breaks stays one line', () => {
    expect(dozerToolCard(SEND, { title: 'T', computer: 'Mac\n mini' })?.action).toBe('send a message to "T" on Mac mini')
  })

  const html = (toolName: string, answer: PermissionAnswer | null): string => {
    const request: PermissionRequest = { id: 'r1', sessionId: 's1', toolName, input: { title: 'T', computer: '<b>Mini</b>', message: 'hi' }, hasSuggestions: false, blockedPath: null, decisionReason: 'why', createdAt: '2027-01-01T10:00:00.000Z' }
    return renderToStaticMarkup(createElement(PermissionCard, { request, answer, active: true, readOnly: false, onAnswer: () => undefined }))
  }

  it('the pending and the answered card show the computer, as text only', () => {
    expect(html(SEND, null)).toContain('Claude wants to send a message to &quot;T&quot; on &lt;b&gt;Mini&lt;/b&gt;')
    expect(html(SEND, { kind: 'allow_once' })).toContain('Send a message to &quot;T&quot; on &lt;b&gt;Mini&lt;/b&gt;')
    expect(html(STARTS[0]!, null)).toContain('Claude wants to start the linked session &quot;T&quot; on &lt;b&gt;Mini&lt;/b&gt;')
  })
})
