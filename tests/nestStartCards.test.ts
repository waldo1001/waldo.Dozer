import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PermissionAnswer, PermissionRequest } from '../src/shared/contracts'
import { codexAnsweredLabel, codexCardView } from '../src/renderer/src/chat/codex/codexCardView'
import { CodexPermissionCard } from '../src/renderer/src/chat/codex/CodexPermissionCard'
import { copilotAnsweredLabel, copilotCardView } from '../src/renderer/src/chat/copilot/copilotCardView'
import { CopilotPermissionCard } from '../src/renderer/src/chat/copilot/CopilotPermissionCard'
import { PermissionCard } from '../src/renderer/src/chat/PermissionCard'

// Slice 100b (B6, B7): the start cards of the three engines offer "Allow for this session"; a start without a card still leaves a resolved line.
const request = (toolName: string, over: Partial<PermissionRequest> = {}): PermissionRequest => ({
  id: 'r1', sessionId: 's1', toolName, input: { title: 'fix tests', prompt: 'run them' }, hasSuggestions: false, blockedPath: null, decisionReason: 'Starts a nested session.', createdAt: '2026-11-24T10:00:00.000Z', ...over
})
const claude = (over: Partial<PermissionRequest> = {}): PermissionRequest => request('mcp__claunes-links__start_session', over)
const codex = (over: Partial<PermissionRequest> = {}): PermissionRequest => request('CodexStartSession', over)
const copilot = (over: Partial<PermissionRequest> = {}): PermissionRequest => request('CopilotStartSession', over)

const SESSION_BUTTON = { label: 'Allow for this session', answer: { kind: 'allow_session' }, tone: 'plain' }

describe('B6 the start card buttons', () => {
  it('the Codex start card has Allow once, Allow for this session, Deny', () => {
    const view = codexCardView(codex())
    expect(view.buttons.map((b) => b.label)).toEqual(['Allow once', 'Allow for this session', 'Deny'])
    expect(view.buttons[1]).toEqual(SESSION_BUTTON)
  })

  it('the Copilot start card has Allow once, Allow for this session, Deny', () => {
    const view = copilotCardView(copilot())
    expect(view.buttons.map((b) => b.label)).toEqual(['Allow once', 'Allow for this session', 'Deny'])
    expect(view.buttons[1]).toEqual(SESSION_BUTTON)
    expect(view.buttons.some((b) => b.label === 'Stop')).toBe(false)
  })

  it('the Claude card shows Allow for this session with offersSession, without suggestions', () => {
    const html = (req: PermissionRequest): string => renderToStaticMarkup(createElement(PermissionCard, { request: req, answer: null, active: true, readOnly: false, onAnswer: () => undefined }))
    expect(html(claude({ offersSession: true, hasSuggestions: false }))).toContain('>Allow for this session</button>')
    expect(html(claude({ hasSuggestions: true }))).not.toContain('Allow for this session') // slice 111 (P2): SDK suggestions alone no longer show it
    expect(html(claude({ hasSuggestions: false }))).not.toContain('Allow for this session')
    expect(html(claude({ offersSession: false, hasSuggestions: false }))).not.toContain('Allow for this session')
  })

  it('the rendered Codex and Copilot start cards carry the button', () => {
    const codexHtml = renderToStaticMarkup(createElement(CodexPermissionCard, { request: codex(), answer: null, active: true, readOnly: false, onAnswer: () => undefined }))
    const copilotHtml = renderToStaticMarkup(createElement(CopilotPermissionCard, { request: copilot(), answer: null, active: true, readOnly: false, onAnswer: () => undefined }))
    expect(codexHtml).toContain('>Allow for this session</button>')
    expect(copilotHtml).toContain('>Allow for this session</button>')
  })

  it('other Codex and Copilot cards are unchanged', () => {
    expect(codexCardView(request('CodexMcpCall', { input: { tool: 't', server: 's' } })).buttons.map((b) => b.label)).toEqual(['Allow once', 'Deny', 'Stop'])
    expect(copilotCardView({ ...request('CopilotRequest', { input: { kind: 'shell', command: 'ls' } }) }).buttons.map((b) => b.label)).toEqual(['Allow once', 'Deny', 'Stop'])
  })
})

describe('B7 resolved lines', () => {
  const once: PermissionAnswer = { kind: 'allow_once' }

  it('codexAnsweredLabel and copilotAnsweredLabel: autoAllowed wins over the answer, no flag keeps the old labels', () => {
    for (const label of [codexAnsweredLabel, copilotAnsweredLabel]) {
      expect(label(once, { autoAllowed: 'account' })).toBe('Allowed by the account setting')
      expect(label(once, { autoAllowed: 'session' })).toBe('Allowed for this session')
      expect(label({ kind: 'allow_session' })).toBe('Allowed for the session')
      expect(label({ kind: 'allow_session' }, {})).toBe('Allowed for the session')
      expect(label(once, {})).toBe('Allowed once')
    }
  })

  it('the three cards draw the label of a start without a card', () => {
    const render = (kind: 'claude' | 'codex' | 'copilot', over: Partial<PermissionRequest>): string => {
      const Card = kind === 'claude' ? PermissionCard : kind === 'codex' ? CodexPermissionCard : CopilotPermissionCard
      const req = kind === 'claude' ? claude(over) : kind === 'codex' ? codex(over) : copilot(over)
      return renderToStaticMarkup(createElement(Card, { request: req, answer: once, active: true, readOnly: false, onAnswer: () => undefined }))
    }
    for (const kind of ['claude', 'codex', 'copilot'] as const) {
      expect(render(kind, { autoAllowed: 'account' })).toContain('Allowed by the account setting')
      expect(render(kind, { autoAllowed: 'session' })).toContain('Allowed for this session')
      expect(render(kind, {})).toContain('Allowed once')
    }
  })

  it('a start card answered with the button keeps the existing labels', () => {
    const session: PermissionAnswer = { kind: 'allow_session' }
    const render = (Card: typeof PermissionCard, req: PermissionRequest): string => renderToStaticMarkup(createElement(Card, { request: req, answer: session, active: true, readOnly: false, onAnswer: () => undefined }))
    expect(render(PermissionCard, claude({ offersSession: true }))).toContain('Allowed for this session')
    expect(render(CodexPermissionCard, codex())).toContain('Allowed for the session')
    expect(render(CopilotPermissionCard, copilot())).toContain('Allowed for the session')
  })
})
