import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PermissionAnswer, PermissionRequest } from '../src/shared/contracts'
import { copilotAnsweredLabel, copilotCardView, copilotDenyAnswer, isCopilotApproval } from '../src/renderer/src/chat/copilot/copilotCardView'
import { CopilotPermissionCard } from '../src/renderer/src/chat/copilot/CopilotPermissionCard'

// Slice 74c, B12.4 (decisions 713, 834, 788): the approval card of Copilot, as a pure view plus a thin component.
const request = (input: Record<string, unknown>, decisionReason: string | null = null): PermissionRequest => ({
  id: 'r1', sessionId: 's1', toolName: 'CopilotRequest', input, hasSuggestions: false, blockedPath: null, decisionReason, createdAt: '2026-11-17T10:00:00.000Z'
})
const read = request({ kind: 'read', path: '/elsewhere/notes.txt' }, 'Read the notes')
const write = request({ kind: 'write', fileName: '/work/demo/a.txt', diff: '+hello', canOfferSession: true }, 'Write a.txt')
const shell = request({ kind: 'shell', command: 'npm test', canOfferSession: true }, 'Run the tests')
const url = request({ kind: 'url', url: 'https://example.com/x' })
const mcp = request({ kind: 'mcp', serverName: 'fx', toolName: 'fx_echo', args: '{"text":"hi"}' })
const labels = (view: ReturnType<typeof copilotCardView>): string[] => view.buttons.map((b) => b.label)

describe('copilotCardView', () => {
  it('a read: the title, the path, the intention and three buttons', () => {
    const view = copilotCardView(read)
    expect(view.title).toBe('Copilot wants to read a file')
    expect(view.shown).toBe('/elsewhere/notes.txt')
    expect(view.reason).toBe('Read the notes')
    expect(labels(view)).toEqual(['Allow once', 'Deny', 'Stop'])
  })

  it('a write: the file, the diff, and "Allow file changes for the session" when Copilot offered it', () => {
    const view = copilotCardView(write)
    expect(view.title).toBe('Copilot wants to change a file')
    expect(view.shown).toBe('/work/demo/a.txt')
    expect(view.diff).toBe('+hello')
    expect(labels(view)).toEqual(['Allow once', 'Allow file changes for the session', 'Deny', 'Stop'])
    expect(view.buttons.map((b) => b.answer)).toEqual<PermissionAnswer[]>([{ kind: 'allow_once' }, { kind: 'allow_session' }, { kind: 'deny' }, { kind: 'stop' }])
  })

  it('a shell command: the command and "Allow this command for the session" when offered', () => {
    const view = copilotCardView(shell)
    expect(view.title).toBe('Copilot wants to run a command')
    expect(view.shown).toBe('npm test')
    expect(view.diff).toBeNull()
    expect(labels(view)).toEqual(['Allow once', 'Allow this command for the session', 'Deny', 'Stop'])
  })

  it('a write or a command Copilot did not offer for the session has no session button', () => {
    expect(labels(copilotCardView(request({ kind: 'write', fileName: '/w/a', diff: '' })))).toEqual(['Allow once', 'Deny', 'Stop'])
    expect(labels(copilotCardView(request({ kind: 'shell', command: 'ls', canOfferSession: false })))).toEqual(['Allow once', 'Deny', 'Stop'])
  })

  it('a web address, a connector tool and a read never have a session button, even when the input says so', () => {
    const view = copilotCardView(url)
    expect(view.title).toBe('Copilot wants to open a web address')
    expect(view.shown).toBe('https://example.com/x')
    expect(labels(view)).toEqual(['Allow once', 'Deny', 'Stop'])
    expect(labels(copilotCardView(request({ kind: 'url', url: 'u', canOfferSession: true })))).toEqual(['Allow once', 'Deny', 'Stop'])
    expect(labels(copilotCardView(request({ kind: 'read', path: '/p', canOfferSession: true })))).toEqual(['Allow once', 'Deny', 'Stop'])
    const tool = copilotCardView(mcp)
    expect(tool.title).toBe('Copilot wants to use a connector tool')
    expect(tool.shown).toBe('fx / fx_echo')
    expect(tool.detail).toBe('{"text":"hi"}')
    expect(labels(tool)).toEqual(['Allow once', 'Deny', 'Stop'])
    expect(labels(copilotCardView(request({ kind: 'mcp', serverName: 's', toolName: 't', args: '', canOfferSession: true })))).toEqual(['Allow once', 'Deny', 'Stop'])
  })

  it('the Deny button opens the note box; the others answer at once', () => {
    const view = copilotCardView(write)
    expect(view.buttons.map((b) => b.opensNote === true)).toEqual([false, false, true, false])
  })

  it('a malformed input does not throw', () => {
    expect(copilotCardView(request({})).shown).toBe('')
    expect(copilotCardView(request({ kind: 'write', fileName: 3 })).shown).toBe('')
  })

  it('the deny note is sent as deny.note, trimmed; no text sends a plain deny', () => {
    expect(copilotDenyAnswer('  use the other folder ')).toEqual({ kind: 'deny', note: 'use the other folder' })
    expect(copilotDenyAnswer('   ')).toEqual({ kind: 'deny' })
    expect(copilotDenyAnswer('')).toEqual({ kind: 'deny' })
  })

  it('names the answers the way the card shows them', () => {
    expect(copilotAnsweredLabel({ kind: 'allow_once' })).toBe('Allowed once')
    expect(copilotAnsweredLabel({ kind: 'allow_session' })).toBe('Allowed for the session')
    expect(copilotAnsweredLabel({ kind: 'deny' })).toBe('Denied')
    expect(copilotAnsweredLabel({ kind: 'deny', note: 'no' })).toBe('Denied')
    expect(copilotAnsweredLabel({ kind: 'stop' })).toBe('Stopped')
  })

  it('MessageList takes the tool names CopilotRequest and CopilotStartSession and no other', () => {
    expect(isCopilotApproval('CopilotRequest')).toBe(true)
    expect(isCopilotApproval('CopilotStartSession')).toBe(true)
    expect(isCopilotApproval('CodexCommand')).toBe(false)
    expect(isCopilotApproval('AskUserQuestion')).toBe(false)
    expect(isCopilotApproval('Bash')).toBe(false)
  })
})

describe('CopilotPermissionCard', () => {
  const html = (req: PermissionRequest, answer: PermissionAnswer | null = null, active = true): string =>
    renderToStaticMarkup(createElement(CopilotPermissionCard, { request: req, answer, active, readOnly: false, onAnswer: () => undefined }))

  it('pending shell: the title, the command in a pre, the intention, four buttons, and no note box yet', () => {
    const out = html(shell)
    expect(out).toContain('Copilot wants to run a command')
    expect(out).toMatch(/<pre[^>]*>npm test<\/pre>/)
    expect(out).toContain('Run the tests')
    for (const label of ['Allow once', 'Allow this command for the session', 'Deny', 'Stop']) expect(out).toContain(`>${label}</button>`)
    expect(out).not.toContain('<input')
    expect(out).not.toContain('Tell Copilot why')
  })

  it('a write: the file in a pre and a closed Show changes disclosure', () => {
    const out = html(write)
    expect(out).toMatch(/<pre[^>]*>\/work\/demo\/a\.txt<\/pre>/)
    expect(out).toContain('Show changes')
    expect(out).not.toContain('+hello')
    expect(out).toContain('>Allow file changes for the session</button>')
  })

  it('a url and a connector tool: no session button', () => {
    expect(html(url)).not.toContain('for the session')
    expect(html(mcp)).not.toContain('for the session')
    expect(html(mcp)).toContain('fx / fx_echo')
  })

  it('resolved: one line with the answer; a card nobody can answer any more says so', () => {
    expect(html(shell, { kind: 'stop' })).toContain('Stopped')
    expect(html(shell, { kind: 'allow_session' })).toContain('Allowed for the session')
    expect(html(shell, { kind: 'allow_once' })).toContain('Allowed once')
    expect(html(shell, { kind: 'deny' })).toContain('Denied')
    expect(html(shell, null, false)).toContain('Not answered')
    expect(html(shell, { kind: 'stop' })).not.toContain('Allow once')
    expect(html(shell, { kind: 'stop' })).toContain('Copilot wants to run a command')
  })
})
