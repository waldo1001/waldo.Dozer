import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PermissionAnswer, PermissionRequest } from '../src/shared/contracts'
import { codexCardView, isCodexApproval } from '../src/renderer/src/chat/codex/codexCardView'
import { CodexPermissionCard } from '../src/renderer/src/chat/codex/CodexPermissionCard'

// Slice 78b (B3.4, P9): the start card of a nested Codex session, as a pure view plus the thin component.
const REASON = 'Starts a nested Codex session on this profile, in this folder, in Edit in folder mode. It runs on this subscription.'
const request = (input: Record<string, unknown>): PermissionRequest => ({
  id: 'r1', sessionId: 's1', toolName: 'CodexStartSession', input, hasSuggestions: false, blockedPath: null, decisionReason: REASON, createdAt: '2026-11-16T10:00:00.000Z'
})
const start = request({ title: 'fix tests', prompt: 'Run the tests and fix the failing one.' })

describe('codexCardView: CodexStartSession', () => {
  it('has the title, Allow once, Allow for this session and Deny, and no Stop', () => {
    const view = codexCardView(start)
    expect(view.title).toBe('Codex wants to start a nested session "fix tests"')
    expect(view.buttons.map((b) => b.label)).toEqual(['Allow once', 'Allow for this session', 'Deny'])
    expect(view.buttons.map((b) => b.answer)).toEqual<PermissionAnswer[]>([{ kind: 'allow_once' }, { kind: 'allow_session' }, { kind: 'deny' }])
    expect(view.buttons.some((b) => b.label === 'Stop')).toBe(false)
    expect(view.reason).toBe(REASON)
  })

  it('is a Codex approval card, so MessageList draws it with the Codex view', () => {
    expect(isCodexApproval('CodexStartSession')).toBe(true)
  })

  it('shows the prompt, cut to 4,000 characters including the ellipsis', () => {
    expect(codexCardView(start).prompt).toBe('Run the tests and fix the failing one.')
    const long = codexCardView(request({ title: 't', prompt: 'x'.repeat(6000) })).prompt ?? ''
    expect(long.length).toBe(4000)
    expect(long.endsWith('…')).toBe(true)
  })

  it('a missing title or prompt does not throw', () => {
    const bare = codexCardView(request({}))
    expect(bare.title).toBe('Codex wants to start a nested session')
    expect(bare.prompt).toBeNull()
    expect(bare.command).toBeNull()
    expect(bare.files).toEqual([])
  })

  it('the other cards have no prompt', () => {
    expect(codexCardView({ ...start, toolName: 'CodexCommand', input: { command: 'ls' } }).prompt).toBeNull()
  })
})

describe('CodexPermissionCard: CodexStartSession', () => {
  const html = (answer: PermissionAnswer | null = null, active = true): string =>
    renderToStaticMarkup(createElement(CodexPermissionCard, { request: start, answer, active, readOnly: false, onAnswer: () => undefined }))

  it('pending: the title, the prompt in a pre, the reason, three buttons, no Stop, no note box', () => {
    const out = html()
    expect(out).toContain('Codex wants to start a nested session &quot;fix tests&quot;')
    expect(out).toMatch(/<pre[^>]*>Run the tests and fix the failing one\.<\/pre>/)
    expect(out).toContain('in Edit in folder mode')
    expect(out).toContain('>Allow once</button>')
    expect(out).toContain('>Deny</button>')
    expect(out).not.toContain('>Stop</button>')
    expect(out).toContain('>Allow for this session</button>')
    expect(out).not.toContain('<input')
  })

  it('resolved: one line with the answer and the title', () => {
    expect(html({ kind: 'allow_once' })).toContain('Allowed once')
    expect(html({ kind: 'deny' })).toContain('Denied')
    expect(html({ kind: 'deny' })).toContain('fix tests')
    expect(html({ kind: 'deny' })).toContain('Run the tests and fix the failing one.')
    expect(html(null, false)).toContain('Not answered')
    expect(html({ kind: 'deny' })).not.toContain('>Allow once</button>')
  })

  it('a prompt with markup renders as text', () => {
    const evil = request({ title: 't', prompt: '<img src=x onerror=alert(1)>' })
    const render = (answer: PermissionAnswer | null): string =>
      renderToStaticMarkup(createElement(CodexPermissionCard, { request: evil, answer, active: true, readOnly: false, onAnswer: () => undefined }))
    for (const out of [render(null), render({ kind: 'deny' })]) {
      expect(out).toContain('&lt;img')
      expect(out).not.toContain('<img')
    }
  })
})

// Slice 258h (B11.1): a start on another computer is a linked session there, and the title says so.
describe('codexCardView: CodexStartSession on another computer', () => {
  it('names the computer and calls it a linked session; without a computer it reads as before', () => {
    expect(codexCardView(request({ title: 'T', prompt: 'p', computer: 'Mini' })).title).toBe('Codex wants to start the linked session "T" on Mini')
    expect(codexCardView(request({ prompt: 'p', computer: 'Mini' })).title).toBe('Codex wants to start the linked session on Mini')
    expect(codexCardView(request({ title: 'T', prompt: 'p' })).title).toBe('Codex wants to start a nested session "T"')
  })
})
