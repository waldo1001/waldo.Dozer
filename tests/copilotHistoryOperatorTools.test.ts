import { describe, expect, it } from 'vitest'
import { operatorToolTable } from '../src/main/operators/providers/tools'
import { OPERATOR_TOOL_NAMES } from '../src/main/operators/providers/toolNames'
import { historyEvents } from '../src/main/sessions/copilot/history'
import type { CopilotEvent } from '../src/main/sessions/copilot/translate'

/** Slice 222: a replayed Copilot operator tool call reads exactly as live, with its name and never its arguments. */
const start = (toolName: string, args: Record<string, unknown>): CopilotEvent[] => [{ type: 'tool.execution_start', data: { toolCallId: 't1', toolName, arguments: args } }]

const blocksOf = (events: ReturnType<typeof historyEvents>): unknown => {
  expect(events).toHaveLength(1)
  const event = events[0]!
  expect(event.type).toBe('assistant_message')
  return event.type === 'assistant_message' ? event.blocks : []
}

describe('Copilot replay of operator tools (slice 222)', () => {
  it('lists the same names as the operator tool table, in the same order', () => {
    expect(OPERATOR_TOOL_NAMES).toEqual(operatorToolTable.map((r) => r.name))
  })

  it('hides the arguments of save_note', () => {
    const events = historyEvents(start('save_note', { title: 'Plan', text: 'secret body' }), { model: null })
    expect(blocksOf(events)).toEqual([{ type: 'tool_use', id: 't1', name: 'DozerLink', input: { tool: 'save_note' } }])
    expect(JSON.stringify(events)).not.toContain('secret body')
  })

  it('hides the text of set_instructions', () => {
    const events = historyEvents(start('set_instructions', { instructions: 'long text' }), { model: null })
    expect(blocksOf(events)).toEqual([{ type: 'tool_use', id: 't1', name: 'DozerLink', input: { tool: 'set_instructions' } }])
  })

  it('shows the title and space of start_in_space, never the prompt', () => {
    const events = historyEvents(start('start_in_space', { space: 'repo', title: 'Fix', prompt: 'do the thing' }), { model: null })
    expect(blocksOf(events)).toEqual([{ type: 'tool_use', id: 't1', name: 'DozerLink', input: { tool: 'start_in_space', title: 'Fix', space: 'repo' } }])
    expect(JSON.stringify(events)).not.toContain('do the thing')
  })

  it('leaves a tool that is not an operator tool as it was', () => {
    const events = historyEvents(start('view', { path: '/x' }), { model: null })
    expect(blocksOf(events)).toEqual([{ type: 'tool_use', id: 't1', name: 'view', input: { path: '/x' } }])
  })

  it('hides the arguments in the Archive call shape too', () => {
    const events = historyEvents(start('save_note', { title: 'Plan', text: 'secret body' }), { model: null, maxEvents: Infinity })
    expect(blocksOf(events)).toEqual([{ type: 'tool_use', id: 't1', name: 'DozerLink', input: { tool: 'save_note' } }])
    expect(JSON.stringify(events)).not.toContain('secret body')
  })
})
