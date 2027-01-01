import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PermissionCard } from '../src/renderer/src/chat/PermissionCard'
import { codexCardView, isCodexApproval } from '../src/renderer/src/chat/codex/codexCardView'
import { copilotCardView, isCopilotApproval } from '../src/renderer/src/chat/copilot/copilotCardView'
import type { PermissionAnswer, PermissionRequest } from '../src/shared/contracts'

// Slice 121c (B13.2 to B13.4): the send card of a Claude, a Codex and a Copilot sender.
const LINK = 'dozer://session/0b5c1d2e-3f40-4a51-8b62-73c4d5e6f708'
const REASON = 'Sends this message to "T" on Test-Alpha (Claude), in /tmp/project. It runs on that subscription, and this session may read that session afterwards.'
const input = { link: LINK, title: 'T', message: 'please say hello' }
const request = (toolName: string, over: Partial<PermissionRequest> = {}): PermissionRequest => ({
  id: 'r1', sessionId: 's1', toolName, input, hasSuggestions: false, blockedPath: null, decisionReason: REASON, createdAt: '2026-11-27T10:00:00.000Z', ...over
})
const SEND = 'mcp__dozer-links__send_to_session'
const labels = (buttons: ReadonlyArray<{ label: string }>): string[] => buttons.map((b) => b.label)

describe('PermissionCard of the Claude send tool (T31)', () => {
  const html = (r: PermissionRequest, answer: PermissionAnswer | null = null): string =>
    renderToStaticMarkup(createElement(PermissionCard, { request: r, answer, active: true, readOnly: false, onAnswer: () => undefined }))

  it('T31: pending, the title names the receiver and the block shows the message', () => {
    const out = html(request(SEND, { offersSession: true }))
    expect(out).toContain('Claude wants to send a message to &quot;T&quot;')
    expect(out).not.toContain('Claude wants to use')
    expect(out).toMatch(/<pre class="permission-command">please say hello<\/pre>/)
    expect(out).toContain('Sends this message to &quot;T&quot; on Test-Alpha (Claude), in /tmp/project.')
    expect(out).toContain('>Allow once</button>')
    expect(out).toContain('>Allow for this session</button>')
  })

  it('T31: with offersSession false or absent there is no Allow for this session button', () => {
    for (const r of [request(SEND, { offersSession: false }), request(SEND)]) {
      const out = html(r)
      expect(out).toContain('Claude wants to send a message to &quot;T&quot;')
      expect(out).toContain('>Allow once</button>')
      expect(out).not.toContain('Allow for this session')
      expect(out).toContain('>Deny</button>')
    }
  })

  it('T31: resolved, the summary shows the receiver title; the other tools are unchanged', () => {
    const out = html(request(SEND), { kind: 'allow_once' })
    expect(out).toContain('Allowed once')
    expect(out).toContain('&quot;T&quot;')
    expect(html(request('Bash', { input: { command: 'ls' } }))).toContain('Claude wants to use')
  })

  it('T31: a message with markup renders as text', () => {
    const evil = request(SEND, { input: { link: LINK, title: '<b>t</b>', message: '<img src=x onerror=alert(1)>' } })
    for (const out of [html(evil), html(evil, { kind: 'deny' })]) {
      expect(out).not.toContain('<img')
      expect(out).not.toContain('<b>t')
    }
  })
})

describe('codexCardView of CodexSendToSession (T32)', () => {
  it('T32: the title names the receiver, the message is the prompt, three buttons with offersSession true', () => {
    const view = codexCardView(request('CodexSendToSession', { offersSession: true }))
    expect(view.title).toBe('Codex wants to send a message to "T"')
    expect(view.prompt).toBe('please say hello')
    expect(view.reason).toBe(REASON)
    expect(view.command).toBeNull()
    expect(labels(view.buttons)).toEqual(['Allow once', 'Allow for this session', 'Deny'])
    expect(view.buttons.map((b) => b.answer)).toEqual<PermissionAnswer[]>([{ kind: 'allow_once' }, { kind: 'allow_session' }, { kind: 'deny' }])
  })

  it('T32: a 5,000 character message comes back in full (no cut, the card has no Details panel)', () => {
    const long = 'x'.repeat(4999) + 'END'
    expect(codexCardView(request('CodexSendToSession', { input: { link: LINK, title: 'T', message: long } })).prompt).toBe(long)
  })

  it('T32: two buttons without offersSession, and when it is false', () => {
    for (const r of [request('CodexSendToSession'), request('CodexSendToSession', { offersSession: false })]) {
      expect(labels(codexCardView(r).buttons)).toEqual(['Allow once', 'Deny'])
    }
  })

  it('T32: is a Codex approval card', () => {
    expect(isCodexApproval('CodexSendToSession')).toBe(true)
  })
})

describe('copilotCardView of CopilotSendToSession (T33)', () => {
  it('T33: the title names the receiver, the message is the prompt, three buttons with offersSession true', () => {
    const view = copilotCardView(request('CopilotSendToSession', { offersSession: true }))
    expect(view.title).toBe('Copilot wants to send a message to "T"')
    expect(view.prompt).toBe('please say hello')
    expect(view.reason).toBe(REASON)
    expect(labels(view.buttons)).toEqual(['Allow once', 'Allow for this session', 'Deny'])
    expect(view.buttons.map((b) => b.answer)).toEqual<PermissionAnswer[]>([{ kind: 'allow_once' }, { kind: 'allow_session' }, { kind: 'deny' }])
  })

  it('T33: a 5,000 character message comes back in full (no cut, the card has no Details panel)', () => {
    const long = 'x'.repeat(4999) + 'END'
    expect(copilotCardView(request('CopilotSendToSession', { input: { link: LINK, title: 'T', message: long } })).prompt).toBe(long)
  })

  it('T33: two buttons without offersSession, and when it is false', () => {
    for (const r of [request('CopilotSendToSession'), request('CopilotSendToSession', { offersSession: false })]) {
      expect(labels(copilotCardView(r).buttons)).toEqual(['Allow once', 'Deny'])
    }
  })

  it('T33: is a Copilot approval card', () => {
    expect(isCopilotApproval('CopilotSendToSession')).toBe(true)
  })
})

// Slice 258h (B11.1): the send card of a Codex and of a Copilot sender names the other computer.
describe('the send card to another computer', () => {
  const there = { ...input, computer: 'Mini' }

  it('Codex', () => {
    expect(codexCardView(request('CodexSendToSession', { input: there })).title).toBe('Codex wants to send a message to "T" on Mini')
    expect(codexCardView(request('CodexSendToSession')).title).toBe('Codex wants to send a message to "T"')
  })

  it('Copilot', () => {
    expect(copilotCardView({ ...request('CopilotSendToSession', { input: there }) }).title).toBe('Copilot wants to send a message to "T" on Mini')
    expect(copilotCardView(request('CopilotSendToSession')).title).toBe('Copilot wants to send a message to "T"')
  })
})
