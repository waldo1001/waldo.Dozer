import { describe, expect, it } from 'vitest'
import { toCopilotServer } from '../src/main/sessions/copilot/mcpTranslate'

// Slice 82b, B2 (P1, P2, P17): a Claude MCP server config as a Copilot `mcpServers` entry, or the reason it was left out.
const skip = (name: string): { skip: string } => ({ skip: `MCP server ${name} has a setting Copilot cannot use; it was left out.` })

describe('B2: toCopilotServer', () => {
  it('a stdio server keeps command, args and env', () => {
    expect(toCopilotServer('fx', { command: 'x', args: ['1'], env: { K: 'v' } })).toEqual({ type: 'stdio', command: 'x', args: ['1'], env: { K: 'v' } })
    expect(toCopilotServer('fx', { type: 'stdio', command: 'x' })).toEqual({ type: 'stdio', command: 'x' })
  })

  it('empty args and env are left out', () => {
    expect(toCopilotServer('fx', { command: 'x', args: [], env: {} })).toEqual({ type: 'stdio', command: 'x' })
  })

  it('an http server keeps url and headers', () => {
    expect(toCopilotServer('h', { type: 'http', url: 'https://h/mcp', headers: { A: 'b' } })).toEqual({ type: 'http', url: 'https://h/mcp', headers: { A: 'b' } })
  })

  it('an sse server is passed on as sse (P2)', () => {
    expect(toCopilotServer('s', { type: 'sse', url: 'https://s/sse' })).toEqual({ type: 'sse', url: 'https://s/sse' })
  })

  it('tools, timeout and workingDirectory are never set', () => {
    const out = toCopilotServer('fx', { command: 'x', tools: ['a'], timeout: 5, workingDirectory: '/tmp' })
    expect(out).toEqual({ type: 'stdio', command: 'x' })
  })

  it('anything Copilot cannot use is skipped with the text', () => {
    expect(toCopilotServer('a', {})).toEqual(skip('a'))
    expect(toCopilotServer('a', { type: 'ws', url: 'x' })).toEqual(skip('a'))
    expect(toCopilotServer('a', { type: 'http', url: '' })).toEqual(skip('a'))
    expect(toCopilotServer('a', { command: '' })).toEqual(skip('a'))
    expect(toCopilotServer('a', 'x')).toEqual(skip('a'))
    expect(toCopilotServer('a', null)).toEqual(skip('a'))
  })

  it('a name outside the pattern is skipped (P17)', () => {
    expect(toCopilotServer('a b', { command: 'x' })).toEqual(skip('a b'))
    expect(toCopilotServer('x'.repeat(65), { command: 'x' })).toEqual(skip('x'.repeat(65)))
    expect(toCopilotServer('', { command: 'x' })).toEqual(skip(''))
  })
})
