import { describe, expect, it } from 'vitest'
import { toolCardHead } from '../src/renderer/src/chat/toolCardHead'

describe('toolCardHead', () => {
  it('Skill with skill and args', () => {
    expect(toolCardHead('Skill', { skill: 'claunes-spec', args: 'do it' })).toEqual({ kind: 'skill', name: 'Skill claunes-spec', summary: 'do it' })
  })

  it('Skill without args has an empty summary', () => {
    expect(toolCardHead('Skill', { skill: 'x' }).summary).toBe('')
    expect(toolCardHead('Skill', { skill: 'x', args: '' }).summary).toBe('')
    expect(toolCardHead('Skill', { skill: 'x', args: 5 }).summary).toBe('')
  })

  it('Skill args are flattened and cut at 60 characters', () => {
    expect(toolCardHead('Skill', { skill: 'x', args: 'a\n  b' }).summary).toBe('a b')
    expect(toolCardHead('Skill', { skill: 'x', args: 'x'.repeat(80) }).summary).toBe('x'.repeat(60) + '…')
  })

  it('Skill with another input shape falls back to the first string input', () => {
    expect(toolCardHead('Skill', { command: 'foo' })).toEqual({ kind: 'skill', name: 'Skill', summary: 'foo' })
  })

  it('plugin MCP shows the server without the plugin prefix', () => {
    const head = toolCardHead('mcp__plugin_bc-observatory_bc-code-atlas__bcatlas_diff', {})
    expect(head.kind).toBe('mcp')
    expect(head.name).toBe('bc-code-atlas · bcatlas_diff')
  })

  it('connector MCP drops claude_ai_', () => {
    expect(toolCardHead('mcp__claude_ai_Atlassian__search', {}).name).toBe('Atlassian · search')
  })

  it('plain server MCP keeps the server', () => {
    expect(toolCardHead('mcp__ifacto-token-tracker__report_token_waste', {}).name).toBe('ifacto-token-tracker · report_token_waste')
  })

  it('MCP without a tool part shows the rest', () => {
    const head = toolCardHead('mcp__solo', {})
    expect(head.kind).toBe('mcp')
    expect(head.name).toBe('solo')
  })

  it('MCP summary is the first string input, empty without one', () => {
    expect(toolCardHead('mcp__a__b', { limit: 3, query: 'hello' }).summary).toBe('hello')
    expect(toolCardHead('mcp__a__b', { limit: 3 }).summary).toBe('')
  })

  it('plain tools are unchanged', () => {
    expect(toolCardHead('Bash', { command: 'npm test' })).toEqual({ kind: 'plain', name: 'Bash', summary: 'npm test' })
    const agent = toolCardHead('Agent', { description: 'Find' })
    expect(agent.kind).toBe('plain')
    expect(agent.summary).toBe('Find')
    expect(toolCardHead('skill', { skill: 'x' }).kind).toBe('plain')
  })
})
