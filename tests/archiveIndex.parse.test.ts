import { describe, expect, it } from 'vitest'
import { parseTranscript, TOOL_OUTPUT_CAP } from '../src/main/archive/index/parse'
import { assistantLine, sampleTranscript, SESSION, toolResultLine, toolUse, userLine } from './archiveIndex.helpers'

describe('parseTranscript', () => {
  it('extracts metadata, tools, files and texts from the documented line shapes', () => {
    const p = parseTranscript(sampleTranscript())
    expect(p.sessionId).toBe(SESSION)
    expect(p.cwd).toBe('/work/demo')
    expect(p.startedAt).toBe('2026-03-01T10:00:00.000Z')
    expect(p.endedAt).toBe('2026-03-01T10:00:09.000Z')
    expect(p.firstPrompt).toBe('please fix the zebra parser')
    expect(p.customTitle).toBe('Zebra fix')
    expect(p.turns).toBe(1)
    expect(p.tools).toEqual({ Read: 2, Edit: 1 })
    expect(p.files).toEqual({ '/work/demo/src/zebra.ts': 2, '/work/demo/README.md': 1 })
    const kinds = p.texts.map((t) => t.kind)
    expect(kinds).toEqual(['user', 'assistant', 'tool_input', 'tool_output', 'tool_input', 'tool_input'])
    expect(p.texts.find((t) => t.kind === 'assistant')?.text).toBe('I will read the file first.')
    // thinking blocks and unknown line types are not indexed
    expect(p.texts.some((t) => t.text.includes('quokkas') || t.text.includes('ignored'))).toBe(false)
  })

  it('indexes tool inputs as pretty JSON with the tool name, and the tool output once', () => {
    const p = parseTranscript(sampleTranscript())
    const input = p.texts.find((t) => t.kind === 'tool_input')!
    expect(input.text.startsWith('Read\n{\n  "file_path"')).toBe(true)
    // the result is in both tool_result and toolUseResult; it must be indexed once
    expect(p.texts.filter((t) => t.kind === 'tool_output')).toHaveLength(1)
  })

  it('falls back to toolUseResult when there is no tool_result text', () => {
    const line = JSON.stringify({
      type: 'user', sessionId: SESSION, timestamp: '2026-03-01T10:00:09.000Z',
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: '' }] },
      toolUseResult: { stdout: 'from the side channel', stderr: '' }
    })
    const p = parseTranscript([line])
    expect(p.texts).toEqual([{ kind: 'tool_output', text: 'from the side channel' }])
  })

  it('caps one tool output at 20 kB and does not count tool results as turns', () => {
    const huge = 'word '.repeat(10_000)
    const p = parseTranscript([userLine('go'), toolResultLine(huge)])
    const out = p.texts.find((t) => t.kind === 'tool_output')!
    expect(out.text.length).toBeLessThanOrEqual(TOOL_OUTPUT_CAP)
    expect(out.text.length).toBeGreaterThan(TOOL_OUTPUT_CAP - 200)
    expect(p.turns).toBe(1)
  })

  it('counts only non-sidechain human messages as turns and skips meta messages', () => {
    const p = parseTranscript([
      userLine('one'),
      userLine('side', { isSidechain: true }),
      userLine('meta caveat', { isMeta: true }),
      userLine('two'),
      assistantLine([{ type: 'text', text: 'ok' }])
    ])
    expect(p.turns).toBe(2)
    expect(p.firstPrompt).toBe('one')
    expect(p.texts.some((t) => t.text === 'meta caveat')).toBe(false)
  })

  it('reads text blocks of array user content and ignores images', () => {
    const line = userLine('', { message: { role: 'user', content: [{ type: 'text', text: 'look at this' }, { type: 'image', source: { data: 'AAAA' } }] } })
    const p = parseTranscript([line])
    expect(p.texts).toEqual([{ kind: 'user', text: 'look at this' }])
    expect(p.turns).toBe(1)
  })

  it('takes the generated title from ai-title lines', () => {
    const p = parseTranscript([userLine('hello'), JSON.stringify({ type: 'ai-title', aiTitle: 'Greeting', sessionId: SESSION })])
    expect(p.aiTitle).toBe('Greeting')
    expect(p.customTitle).toBe('')
  })

  it('skips garbage and a partial last line without throwing', () => {
    const lines = [userLine('complete'), 'not json at all', '', '{"type":"user","message":{"role":"user","content":"cut of']
    const p = parseTranscript(lines)
    expect(p.texts).toEqual([{ kind: 'user', text: 'complete' }])
    expect(p.turns).toBe(1)
  })

  it('collects file paths from MultiEdit and Write inputs and ignores other tools', () => {
    const p = parseTranscript([
      assistantLine([toolUse('MultiEdit', { file_path: '/a/b.ts', edits: [] }), toolUse('Write', { file_path: '/a/c.ts', content: 'x' }), toolUse('Bash', { command: 'ls', file_path: '/not/counted' })])
    ])
    expect(p.files).toEqual({ '/a/b.ts': 1, '/a/c.ts': 1 })
    expect(p.tools).toEqual({ MultiEdit: 1, Write: 1, Bash: 1 })
  })
})
