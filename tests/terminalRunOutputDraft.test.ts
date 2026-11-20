import { describe, expect, it, vi } from 'vitest'
import type { ClaunesApi, ClaunesEvents, TerminalRunOutput } from '../src/shared/contracts'
import { createDraftStore } from '../src/renderer/src/chat/drafts'
import {
  RUN_READY_NOTICE,
  appendRunDraft,
  installRunOutputDrafts,
  runOutputDraftText,
  runOutputFence
} from '../src/renderer/src/terminal/runOutputDraft'

const base: TerminalRunOutput = {
  sessionId: 's1',
  command: 'echo hi',
  end: 'ended',
  exitCode: 0,
  output: 'ok',
  cutChars: 0,
  cutKnown: true
}

describe('run output draft (slice 94b)', () => {
  it('T1 ended, code 0: exactly the B4.3 text', () => {
    expect(runOutputDraftText(base)).toBe(
      ['I ran this in the terminal:', '', '```bash', 'echo hi', '```', '', 'Exit code: 0', '', 'Output:', '', '```text', 'ok', '```'].join('\n')
    )
  })

  it('T2 running: the 2 minute line and no exit code', () => {
    const text = runOutputDraftText({ ...base, end: 'running', exitCode: null })
    expect(text).toContain('The command was still running after 2 minutes.')
    expect(text).not.toContain('Exit code')
  })

  it('T3 shellEnded: the shell line', () => {
    const text = runOutputDraftText({ ...base, end: 'shellEnded', exitCode: null })
    expect(text).toContain('The shell ended before the command finished.')
    expect(text).not.toContain('Exit code')
  })

  it('T4 cut headings, known and unknown', () => {
    expect(runOutputDraftText({ ...base, cutChars: 3412 })).toContain('Output (last 20,000 characters, 3,412 cut):')
    expect(runOutputDraftText({ ...base, cutChars: 3412, cutKnown: false })).toContain('Output (last 20,000 characters, more than 3,412 cut):')
  })

  it('T5 empty output: No output. and only the command fence pair', () => {
    const text = runOutputDraftText({ ...base, output: '' })
    expect(text).toContain('No output.')
    expect(text).not.toContain('Output:')
    expect(text.match(/```/g)).toHaveLength(2)
    expect(text).not.toContain('```text')
  })

  it('T6 a fence inside the output makes the fences four backticks', () => {
    const text = runOutputDraftText({ ...base, output: 'a\n```\nb' })
    expect(text).toContain('````bash')
    expect(text).toContain('````text')
    expect(runOutputFence('x')).toBe('```')
    expect(runOutputFence('a ``` b', '`````')).toBe('``````')
  })

  it('T7 appendRunDraft: empty store takes the draft, existing text gets a blank line first', () => {
    const store = createDraftStore()
    appendRunDraft(store, 's1', 'D')
    expect(store.get('s1').text).toBe('D')
    store.setText('s2', 'hello')
    appendRunDraft(store, 's2', 'D')
    expect(store.get('s2').text).toBe('hello\n\nD')
  })

  it('T8 installRunOutputDrafts writes the key of the event and unsubscribes', () => {
    const store = createDraftStore()
    let handler: ((p: ClaunesEvents['terminal:runOutput']) => void) | undefined
    const off = vi.fn()
    const api = {
      on: vi.fn((event: string, h: (p: never) => void) => {
        expect(event).toBe('terminal:runOutput')
        handler = h as typeof handler
        return off
      })
    } as unknown as Pick<ClaunesApi, 'on'>
    const unsubscribe = installRunOutputDrafts(api, store)
    handler?.({ ...base, sessionId: 's2' })
    expect(store.get('s2').text).toBe(runOutputDraftText({ ...base, sessionId: 's2' }))
    expect(store.get('s1').text).toBe('')
    unsubscribe()
    expect(off).toHaveBeenCalledOnce()
  })

  it('T9 the ready notice text', () => {
    expect(RUN_READY_NOTICE).toBe('Output of the run is in the composer.')
  })
})
