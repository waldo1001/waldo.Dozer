import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PermissionAnswer, PermissionRequest } from '../src/shared/contracts'
import { copilotCardView, isCopilotApproval } from '../src/renderer/src/chat/copilot/copilotCardView'
import { CopilotPermissionCard } from '../src/renderer/src/chat/copilot/CopilotPermissionCard'

// Slice 83b (B3.6, P9): the start card of a nested Copilot session, as a pure view plus the thin component.
const REASON = 'Starts a nested Copilot session on this profile, in this folder, in Accept edits mode. It runs on this subscription.'
const request = (input: Record<string, unknown>): PermissionRequest => ({
  id: 'r1', sessionId: 's1', toolName: 'CopilotStartSession', input, hasSuggestions: false, blockedPath: null, decisionReason: REASON, createdAt: '2026-11-17T10:00:00.000Z'
})
const start = request({ title: 'fix tests', prompt: 'run them' })

describe('copilotCardView: CopilotStartSession', () => {
  it('has the title, the prompt, the reason, Allow once, Allow for this session and Deny, and no Stop, no note box', () => {
    const view = copilotCardView(start)
    expect(view.title).toBe('Copilot wants to start a nested session "fix tests"')
    expect(view.prompt).toBe('run them')
    expect(view.reason).toBe(REASON)
    expect(view.buttons.map((b) => b.label)).toEqual(['Allow once', 'Allow for this session', 'Deny'])
    expect(view.buttons.map((b) => b.answer)).toEqual<PermissionAnswer[]>([{ kind: 'allow_once' }, { kind: 'allow_session' }, { kind: 'deny' }])
    expect(view.buttons.some((b) => b.opensNote === true)).toBe(false)
  })

  it('shows the prompt cut to 4,000 characters including the ellipsis', () => {
    const long = copilotCardView(request({ title: 't', prompt: 'x'.repeat(5000) })).prompt ?? ''
    expect(long.length).toBe(4000)
    expect(long.endsWith('…')).toBe(true)
  })

  it('trims the title and the prompt, and cuts by characters so no surrogate pair is split', () => {
    const view = copilotCardView(request({ title: '  fix tests \n', prompt: '\n  run them  ' }))
    expect(view.title).toBe('Copilot wants to start a nested session "fix tests"')
    expect(view.prompt).toBe('run them')
    const emoji = copilotCardView(request({ title: 't', prompt: '😀'.repeat(4500) })).prompt ?? ''
    expect(Array.from(emoji).length).toBe(4000)
    expect(emoji.endsWith('😀…')).toBe(true)
  })

  it('a missing title or prompt does not throw', () => {
    const bare = copilotCardView(request({}))
    expect(bare.title).toBe('Copilot wants to start a nested session')
    expect(bare.prompt).toBeNull()
  })

  it('the other cards have no prompt', () => {
    expect(copilotCardView({ ...start, toolName: 'CopilotRequest', input: { kind: 'shell', command: 'ls' } }).prompt).toBeNull()
  })

  it('is a Copilot approval card', () => {
    expect(isCopilotApproval('CopilotStartSession')).toBe(true)
  })
})

describe('CopilotPermissionCard: CopilotStartSession', () => {
  const render = (req: PermissionRequest, answer: PermissionAnswer | null = null, active = true): string =>
    renderToStaticMarkup(createElement(CopilotPermissionCard, { request: req, answer, active, readOnly: false, onAnswer: () => undefined }))

  it('pending: the title, the prompt in a pre, the reason, three buttons, no Stop, no note box', () => {
    const out = render(start)
    expect(out).toContain('Copilot wants to start a nested session &quot;fix tests&quot;')
    expect(out).toMatch(/<pre[^>]*>run them<\/pre>/)
    expect(out).toContain('in Accept edits mode')
    expect(out).toContain('>Allow once</button>')
    expect(out).toContain('>Deny</button>')
    expect(out).not.toContain('>Stop</button>')
    expect(out).toContain('>Allow for this session</button>')
    expect(out).not.toContain('<input')
    expect(out).not.toContain('Tell Copilot why')
  })

  it('Deny answers at once: it does not open a note box', () => {
    expect(render(start)).toContain('>Deny</button>')
    expect(copilotCardView(start).buttons[1]?.opensNote).toBeUndefined()
  })

  it('resolved: one line with the answer, the title and the first 120 characters of the prompt, whitespace collapsed', () => {
    const long = request({ title: 'fix tests', prompt: `line one\n\n   line two ${'y'.repeat(300)}` })
    const out = render(long, { kind: 'allow_once' })
    expect(out).toContain('Allowed once')
    expect(out).toContain('Copilot wants to start a nested session')
    expect(out).toContain('line one line two ')
    expect(out).not.toContain('y'.repeat(120))
    expect(render(start, { kind: 'deny' })).toContain('Denied')
    expect(render(start, { kind: 'deny' })).toContain('run them')
    expect(render(start, null, false)).toContain('Not answered')
    expect(render(start, { kind: 'deny' })).not.toContain('>Allow once</button>')
  })

  it('the resolved summary cuts at 120 characters without splitting a surrogate pair', () => {
    const out = render(request({ title: 't', prompt: '😀'.repeat(200) }), { kind: 'deny' })
    expect(out).toContain('😀'.repeat(120))
    expect(out).not.toContain('😀'.repeat(121))
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })

  it('a prompt with markup renders as text', () => {
    const evil = request({ title: 't', prompt: '<img src=x onerror=alert(1)>' })
    for (const out of [render(evil), render(evil, { kind: 'deny' })]) {
      expect(out).toContain('&lt;img')
      expect(out).not.toContain('<img')
    }
  })
})

// Slice 258h (B11.1): a start on another computer is a linked session there, and the title says so.
describe('copilotCardView: CopilotStartSession on another computer', () => {
  it('names the computer and calls it a linked session; without a computer it reads as before', () => {
    expect(copilotCardView(request({ title: 'T', prompt: 'p', computer: 'Mini' })).title).toBe('Copilot wants to start the linked session "T" on Mini')
    expect(copilotCardView(request({ prompt: 'p', computer: 'Mini' })).title).toBe('Copilot wants to start the linked session on Mini')
    expect(copilotCardView(request({ title: 'T', prompt: 'p' })).title).toBe('Copilot wants to start a nested session "T"')
  })
})
