import { describe, expect, it } from 'vitest'
import { editPairs, toolSummary } from '../src/renderer/src/chat/summary'

describe('toolSummary', () => {
  it('Bash shows the first 60 characters of the command', () => {
    expect(toolSummary('Bash', { command: 'npm test' })).toBe('npm test')
    const long = 'x'.repeat(80)
    expect(toolSummary('Bash', { command: long })).toBe('x'.repeat(60) + '…')
  })

  it('Bash flattens a multi-line command', () => {
    expect(toolSummary('Bash', { command: 'cd a\n  && ls' })).toBe('cd a && ls')
  })

  it('Read, Edit, Write and MultiEdit show the path', () => {
    for (const name of ['Read', 'Edit', 'Write', 'MultiEdit']) {
      expect(toolSummary(name, { file_path: '/src/a.ts' })).toBe('/src/a.ts')
    }
    expect(toolSummary('NotebookEdit', { notebook_path: '/n.ipynb' })).toBe('/n.ipynb')
  })

  it('Agent shows the description, falling back to the agent type', () => {
    expect(toolSummary('Agent', { description: 'Find usages', prompt: 'long prompt' })).toBe('Find usages')
    expect(toolSummary('Agent', { subagent_type: 'Explore' })).toBe('Explore')
  })

  it('MCP tools show server and tool name', () => {
    expect(toolSummary('mcp__github__create_issue', {})).toBe('github: create_issue')
    expect(toolSummary('mcp__plugin_bc-observatory_bc-code-atlas__bcatlas_diff', {})).toBe(
      'plugin_bc-observatory_bc-code-atlas: bcatlas_diff'
    )
  })

  it('search tools show their pattern, query or url', () => {
    expect(toolSummary('Grep', { pattern: 'foo' })).toBe('foo')
    expect(toolSummary('Glob', { pattern: '**/*.ts' })).toBe('**/*.ts')
    expect(toolSummary('WebFetch', { url: 'https://example.com' })).toBe('https://example.com')
    expect(toolSummary('WebSearch', { query: 'electron csp' })).toBe('electron csp')
  })

  it('falls back to the first string input, or empty', () => {
    expect(toolSummary('Whatever', { n: 1, s: 'hello' })).toBe('hello')
    expect(toolSummary('Whatever', {})).toBe('')
  })
})

describe('editPairs', () => {
  it('Edit gives one before/after pair', () => {
    expect(editPairs('Edit', { file_path: '/a', old_string: 'a', new_string: 'b' })).toEqual([{ before: 'a', after: 'b' }])
  })

  it('MultiEdit gives a pair per edit', () => {
    expect(
      editPairs('MultiEdit', { file_path: '/a', edits: [{ old_string: '1', new_string: '2' }, { old_string: '3', new_string: '4' }] })
    ).toEqual([
      { before: '1', after: '2' },
      { before: '3', after: '4' }
    ])
  })

  it('Write shows the content as the after side', () => {
    expect(editPairs('Write', { file_path: '/a', content: 'new file' })).toEqual([{ before: '', after: 'new file' }])
  })

  it('returns nothing for other tools or malformed input', () => {
    expect(editPairs('Bash', { command: 'ls' })).toEqual([])
    expect(editPairs('Edit', { file_path: '/a' })).toEqual([])
    expect(editPairs('MultiEdit', { edits: 'nope' })).toEqual([])
  })
})
