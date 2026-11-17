import { describe, expect, it } from 'vitest'
import { toCodexServer } from '../src/main/sessions/codex/mcpTranslate'

// Slice 73a, B3: a Claude MCP server config becomes a Codex one, or is skipped with a text.

const OTHER = (name: string): string => `MCP server ${name} has a setting Codex cannot use; it was left out.`

describe('toCodexServer', () => {
  it('a stdio server (typed or not) keeps command, args and env', () => {
    const expected = { command: 'x', args: ['1'], env: { K: 'v' } }
    expect(toCodexServer('a', { command: 'x', args: ['1'], env: { K: 'v' } })).toEqual(expected)
    expect(toCodexServer('a', { type: 'stdio', command: 'x', args: ['1'], env: { K: 'v' } })).toEqual(expected)
    expect(toCodexServer('a', { command: 'x' })).toEqual({ command: 'x' })
  })

  it('an http server becomes url and http_headers', () => {
    expect(toCodexServer('h', { type: 'http', url: 'https://h/mcp', headers: { A: 'b' } })).toEqual({ url: 'https://h/mcp', http_headers: { A: 'b' } })
    expect(toCodexServer('h', { type: 'http', url: 'https://h/mcp' })).toEqual({ url: 'https://h/mcp' })
  })

  it('an sse server is skipped with the SSE text', () => {
    expect(toCodexServer('s', { type: 'sse', url: 'https://h/sse' })).toEqual({ skip: 'MCP server s uses SSE, which Codex does not support; it was left out.' })
  })

  it('anything else is skipped with the second text', () => {
    expect(toCodexServer('a', {})).toEqual({ skip: OTHER('a') })
    expect(toCodexServer('a', null)).toEqual({ skip: OTHER('a') })
    expect(toCodexServer('a', { type: 'websocket', url: 'ws://x' })).toEqual({ skip: OTHER('a') })
    expect(toCodexServer('a', { type: 'http' })).toEqual({ skip: OTHER('a') })
  })

  it('a name Codex would reject is skipped with the second text', () => {
    expect(toCodexServer('my server', { command: 'x' })).toEqual({ skip: OTHER('my server') })
    expect(toCodexServer('x'.repeat(65), { command: 'x' })).toEqual({ skip: OTHER('x'.repeat(65)) })
    expect(toCodexServer('x'.repeat(64), { command: 'x' })).toEqual({ command: 'x' })
  })
})
