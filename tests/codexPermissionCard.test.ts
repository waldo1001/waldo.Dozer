import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PermissionAnswer, PermissionRequest } from '../src/shared/contracts'
import { codexAnsweredLabel, codexCardView, isCodexApproval } from '../src/renderer/src/chat/codex/codexCardView'
import { CodexPermissionCard } from '../src/renderer/src/chat/codex/CodexPermissionCard'

// Slice 68c, B12.4 (P3, P14, P16, P18): the approval card of Codex, as a pure view plus a thin component.
const request = (toolName: string, input: Record<string, unknown>, decisionReason: string | null = null): PermissionRequest => ({
  id: 'r1', sessionId: 's1', toolName, input, hasSuggestions: false, blockedPath: null, decisionReason, createdAt: '2026-11-14T10:00:00.000Z'
})
const command = request('CodexCommand', { command: 'npm test', cwd: '/work/demo', reason: 'run the tests' }, 'run the tests')
const files = request('CodexFileChange', {
  reason: null,
  changes: [
    { path: 'a.txt', kind: 'add', diff: '+hello' },
    { path: 'b.txt', kind: 'update', diff: '-x\n+y' }
  ]
})

const mcp = request('CodexMcpCall', { server: 'fx', tool: 'fx_echo', params: { text: 'hi', n: 2 }, description: 'Echoes the text back', message: 'Allow the fx MCP server to run tool "fx_echo"?' })

describe('codexCardView', () => {
  it('a command: the title, the command, the reason and four buttons in order', () => {
    const view = codexCardView(command)
    expect(view.title).toBe('Codex wants to run a command')
    expect(view.command).toBe('npm test')
    expect(view.reason).toBe('run the tests')
    expect(view.buttons.map((b) => b.label)).toEqual(['Allow once', 'Allow this command for the session', 'Deny', 'Stop'])
    expect(view.buttons.map((b) => b.answer)).toEqual<PermissionAnswer[]>([{ kind: 'allow_once' }, { kind: 'allow_session' }, { kind: 'deny' }, { kind: 'stop' }])
  })

  it('file changes: the session button reads "Allow these files for the session", the files carry kind and diff', () => {
    const view = codexCardView(files)
    expect(view.title).toBe('Codex wants to change files')
    expect(view.buttons.map((b) => b.label)).toEqual(['Allow once', 'Allow these files for the session', 'Deny', 'Stop'])
    expect(view.files).toEqual([
      { path: 'a.txt', kind: 'add', diff: '+hello' },
      { path: 'b.txt', kind: 'update', diff: '-x\n+y' }
    ])
    expect(view.command).toBeNull()
    expect(view.reason).toBeNull()
  })

  it('slice 73b: an MCP call: the title, the tool description, the params as JSON, three buttons and no session button', () => {
    const view = codexCardView(mcp)
    expect(view.title).toBe('Codex wants to use fx_echo (fx)')
    expect(view.description).toBe('Echoes the text back')
    expect(view.params).toBe(JSON.stringify({ text: 'hi', n: 2 }, null, 2))
    expect(view.command).toBeNull()
    expect(view.buttons.map((b) => b.label)).toEqual(['Allow once', 'Deny', 'Stop'])
    expect(view.buttons.map((b) => b.answer)).toEqual<PermissionAnswer[]>([{ kind: 'allow_once' }, { kind: 'deny' }, { kind: 'stop' }])
  })

  it('slice 73b: MCP params are cut to 4,000 characters; missing fields are empty, not a throw', () => {
    const long = codexCardView(request('CodexMcpCall', { server: 's', tool: 't', params: { a: 'x'.repeat(6000) } }))
    expect(long.params).not.toBeNull()
    expect((long.params ?? '').length).toBe(4000)
    expect((long.params ?? '').endsWith('…')).toBe(true)
    const bare = codexCardView(request('CodexMcpCall', { server: null, tool: null, params: null, description: null, message: null }))
    expect(bare.params).toBeNull()
    expect(bare.description).toBeNull()
    expect(bare.title).toBe('Codex wants to use a tool')
    expect(codexCardView(request('CodexMcpCall', { server: 'fx', tool: 'fx_echo', params: 'text=hi' })).params).toBe('text=hi')
  })

  it('a malformed input does not throw', () => {
    expect(codexCardView(request('CodexFileChange', { changes: 'x' })).files).toEqual([])
    expect(codexCardView(request('CodexCommand', {})).command).toBe('')
  })

  it('names the answers the way the card shows them', () => {
    expect(codexAnsweredLabel({ kind: 'allow_once' })).toBe('Allowed once')
    expect(codexAnsweredLabel({ kind: 'allow_session' })).toBe('Allowed for the session')
    expect(codexAnsweredLabel({ kind: 'deny' })).toBe('Denied')
    expect(codexAnsweredLabel({ kind: 'stop' })).toBe('Stopped')
  })

  it('MessageList takes these four tool names and no other', () => {
    expect(isCodexApproval('CodexCommand')).toBe(true)
    expect(isCodexApproval('CodexFileChange')).toBe(true)
    expect(isCodexApproval('CodexMcpCall')).toBe(true)
    expect(isCodexApproval('CodexStartSession')).toBe(true)
    expect(isCodexApproval('Bash')).toBe(false)
    expect(isCodexApproval('AskUserQuestion')).toBe(false)
  })
})

describe('CodexPermissionCard', () => {
  const html = (req: PermissionRequest, answer: PermissionAnswer | null = null, active = true): string =>
    renderToStaticMarkup(createElement(CodexPermissionCard, { request: req, answer, active, readOnly: false, onAnswer: () => undefined }))

  it('pending: the title, the command in a pre, the reason, four buttons and no note box (P18)', () => {
    const out = html(command)
    expect(out).toContain('Codex wants to run a command')
    expect(out).toMatch(/<pre[^>]*>npm test<\/pre>/)
    expect(out).toContain('run the tests')
    for (const label of ['Allow once', 'Allow this command for the session', 'Deny', 'Stop']) expect(out).toContain(`>${label}</button>`)
    expect(out).not.toContain('<input')
  })

  it('file changes: each path with its kind, and a Show changes disclosure that is closed', () => {
    const out = html(files)
    expect(out).toContain('a.txt')
    expect(out).toContain('b.txt')
    expect(out).toContain('Show changes')
    expect(out).not.toContain('+hello')
    expect(out).toContain('>Allow these files for the session</button>')
  })

  it('slice 73b: an MCP call card: title, description, params in a pre, three buttons, no session button', () => {
    const out = html(mcp)
    expect(out).toContain('Codex wants to use fx_echo (fx)')
    expect(out).toContain('Echoes the text back')
    expect(out).toMatch(/<pre[^>]*>[^<]*&quot;text&quot;: &quot;hi&quot;/)
    for (const label of ['Allow once', 'Deny', 'Stop']) expect(out).toContain(`>${label}</button>`)
    expect(out).not.toContain('for the session')
    expect(out).not.toContain('<input')
  })

  it('slice 73b: a resolved MCP call card keeps its title', () => {
    expect(html(mcp, { kind: 'allow_once' })).toContain('Allowed once')
    expect(html(mcp, { kind: 'allow_once' })).toContain('Codex wants to use fx_echo (fx)')
    expect(html(mcp, { kind: 'deny' })).toContain('Denied')
  })

  it('resolved: one line with the answer; a card nobody can answer any more says so', () => {
    expect(html(command, { kind: 'stop' })).toContain('Stopped')
    expect(html(command, { kind: 'allow_session' })).toContain('Allowed for the session')
    expect(html(command, { kind: 'deny' })).toContain('Denied')
    expect(html(command, null, false)).toContain('Not answered')
    expect(html(command, { kind: 'stop' })).not.toContain('Allow once')
  })
})
