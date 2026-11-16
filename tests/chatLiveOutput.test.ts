import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import { ToolCard } from '../src/renderer/src/chat/ToolCard'
import { foldEvent, reduceEvents, type ViewBlock } from '../src/renderer/src/chat/model'

// Decision 702: a running Codex command shows its output in its card, the last 200 lines; the result replaces it.
const AT = '2026-11-15T10:00:00.000Z'
const use = (id: string): ChatEvent => ({ type: 'assistant_message', messageId: id, blocks: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'count' } }], model: 'm', at: AT })
const delta = (id: string, text: string): ChatEvent => ({ type: 'tool_output_delta', toolUseId: id, text, at: AT })
const result = (id: string, content: string): ChatEvent => ({ type: 'tool_result', toolUseId: id, content, isError: false, at: AT })
const toolOf = (events: ChatEvent[], id: string): Extract<ViewBlock, { type: 'tool' }> => {
  for (const item of reduceEvents(events).items) {
    if (item.kind !== 'assistant') continue
    for (const block of item.blocks) if (block.type === 'tool' && block.id === id) return block
  }
  throw new Error('no such tool')
}
const lines = (n: number, from = 1): string => Array.from({ length: n }, (_, i) => `line ${from + i}\n`).join('')

describe('reduceEvents with live output', () => {
  it('accumulates the deltas per tool', () => {
    const tool = toolOf([use('c1'), use('c2'), delta('c1', '1\n'), delta('c2', 'x\n'), delta('c1', '2\n')], 'c1')
    expect(tool.liveOutput).toBe('1\n2\n')
    expect(tool.result).toBeNull()
  })

  it('keeps the last 200 lines and says that earlier output is not shown', () => {
    const tool = toolOf([use('c1'), delta('c1', lines(250))], 'c1')
    const shown = (tool.liveOutput ?? '').split('\n')
    expect(shown[0]).toBe('… (earlier output not shown)')
    expect(shown[1]).toBe('line 51')
    expect(shown.filter((l) => l.startsWith('line '))).toHaveLength(200)
    expect(shown[shown.length - 2]).toBe('line 250')
    // Exactly 200 lines: nothing is cut.
    expect(toolOf([use('c1'), delta('c1', lines(200))], 'c1').liveOutput?.startsWith('… ')).toBe(false)
  })

  it('a replace event starts the output again with its text', () => {
    const events: ChatEvent[] = [use('c1'), delta('c1', 'old 1\n'), delta('c1', 'old 2\n'), { type: 'tool_output_delta', toolUseId: 'c1', text: 'tail\n', replace: true, at: AT }, delta('c1', 'new\n')]
    expect(toolOf(events, 'c1').liveOutput).toBe('tail\nnew\n')
  })

  it('the result replaces the live output', () => {
    const tool = toolOf([use('c1'), delta('c1', '1\n'), result('c1', 'final')], 'c1')
    expect(tool.result).toEqual({ content: 'final', isError: false })
    expect(tool.liveOutput).toBeUndefined()
  })

  it('output of a tool that is not shown is ignored', () => {
    expect(() => reduceEvents([delta('ghost', 'x\n')])).not.toThrow()
    expect(reduceEvents([delta('ghost', 'x\n')]).items).toEqual([])
  })

  it('a tool without output has no liveOutput field', () => {
    expect(toolOf([use('c1')], 'c1')).not.toHaveProperty('liveOutput')
  })
})

describe('foldEvent', () => {
  it('appends events, and a result removes the deltas of its tool only', () => {
    let log: ChatEvent[] = []
    for (const e of [use('c1'), use('c2'), delta('c1', 'a'), delta('c2', 'b'), delta('c1', 'c')]) log = foldEvent(log, e)
    expect(log).toHaveLength(5)
    log = foldEvent(log, result('c1', 'done'))
    expect(log.filter((e) => e.type === 'tool_output_delta')).toMatchObject([{ toolUseId: 'c2' }])
    expect(log[log.length - 1]).toMatchObject({ type: 'tool_result', toolUseId: 'c1' })
  })

  it('a replace event drops the earlier output of its tool only', () => {
    let log: ChatEvent[] = []
    for (const e of [use('c1'), use('c2'), delta('c1', 'a'), delta('c2', 'b'), { type: 'tool_output_delta', toolUseId: 'c1', text: 'tail', replace: true, at: AT } as ChatEvent]) log = foldEvent(log, e)
    expect(log.filter((e) => e.type === 'tool_output_delta')).toMatchObject([{ toolUseId: 'c2', text: 'b' }, { toolUseId: 'c1', text: 'tail' }])
  })

  it('does not change the log it was given', () => {
    const log = [use('c1'), delta('c1', 'a')]
    foldEvent(log, result('c1', 'done'))
    expect(log).toHaveLength(2)
  })
})

describe('ToolCard with live output', () => {
  const card = (block: ViewBlock & { type: 'tool' }, live: boolean): string => renderToStaticMarkup(createElement(ToolCard, { block, live }))
  const base = { type: 'tool' as const, id: 'c1', name: 'Bash', input: { command: 'count' }, children: [] }

  it('a running card is open and shows the output in a pre', () => {
    const html = card({ ...base, result: null, liveOutput: '1\n2\n' }, true)
    expect(html).toContain('tool-body')
    expect(html).toContain('tool-live')
    expect(html).toContain('1\n2\n')
    expect(html).toContain('aria-expanded="true"')
  })

  it('a running card without output yet stays closed as today', () => {
    const html = card({ ...base, result: null }, true)
    expect(html).not.toContain('tool-body')
  })

  it('a card with its result shows the result and no live view', () => {
    const html = card({ ...base, result: { content: 'final', isError: false }, liveOutput: '1\n' }, true)
    expect(html).not.toContain('tool-live')
  })

  it('a card of a session that is not running shows no live view', () => {
    expect(card({ ...base, result: null, liveOutput: '1\n' }, false)).not.toContain('tool-live')
  })
})
