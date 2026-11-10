import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AssistantMessage } from '../src/renderer/src/chat/AssistantMessage'
import { reduceEvents, type ChatItem, type ViewBlock } from '../src/renderer/src/chat/model'
import { ToolCard } from '../src/renderer/src/chat/ToolCard'
import { findToolPath, jumpRole, ToolJumpContext, type ToolJump } from '../src/renderer/src/chat/toolJump'
import { TaskRow } from '../src/renderer/src/panel/overview/TasksRow'
import type { ChatEvent, TaskView } from '../src/shared/contracts'

const AT = '2026-11-06T10:00:00.000Z'
const asst = (messageId: string, toolId: string, parent: string | null = null): ChatEvent => ({
  type: 'assistant_message',
  messageId,
  blocks: [{ type: 'tool_use', id: toolId, name: 'Agent', input: { prompt: 'x' } }],
  model: 'm',
  at: AT,
  parentToolUseId: parent
})
const nested: ChatEvent[] = [asst('m1', 't1'), asst('m2', 't2', 't1'), asst('m3', 't3', 't2')]
const jump = (path: string[]): ToolJump => ({ path, seq: 1, onArrived: () => undefined })

describe('findToolPath', () => {
  it('path top level: one assistant with tool t1 is [t1]', () => {
    expect(findToolPath(reduceEvents([asst('m1', 't1')]).items, 't1')).toEqual(['t1'])
  })
  it('path nested: t1, then t2 under t1, then t3 under t2 is [t1, t2, t3]', () => {
    expect(findToolPath(reduceEvents(nested).items, 't3')).toEqual(['t1', 't2', 't3'])
    expect(findToolPath(reduceEvents(nested).items, 't2')).toEqual(['t1', 't2'])
  })
  it('path missing: an unknown id is null', () => {
    expect(findToolPath(reduceEvents(nested).items, 't-missing')).toBeNull()
    expect(findToolPath([], 't1')).toBeNull()
  })
  it('finds a card in a later assistant message at the top level', () => {
    expect(findToolPath(reduceEvents([asst('m1', 't1'), asst('m2', 't9')]).items, 't9')).toEqual(['t9'])
  })
})

describe('jumpRole', () => {
  it('roles: target is the last of the path, ancestor any other, none otherwise or without a jump', () => {
    const j = jump(['t1', 't2'])
    expect(jumpRole(j, 't1')).toBe('ancestor')
    expect(jumpRole(j, 't2')).toBe('target')
    expect(jumpRole(j, 't9')).toBe('none')
    expect(jumpRole(null, 't1')).toBe('none')
  })
})

type ToolBlock = Extract<ViewBlock, { type: 'tool' }>
const block: ToolBlock = { type: 'tool', id: 't1', name: 'Agent', input: { prompt: 'x' }, result: null, children: [] }

describe('ToolCard under a jump', () => {
  it('closed without a jump: no tool-body, but the card carries its id', () => {
    const html = renderToStaticMarkup(createElement(ToolCard, { block, live: false }))
    expect(html).not.toContain('tool-body')
    expect(html).toContain('data-tool-id="t1"')
  })
  it('a card on the path starts open', () => {
    const html = renderToStaticMarkup(createElement(ToolJumpContext.Provider, { value: jump(['t1']) }, createElement(ToolCard, { block, live: false })))
    expect(html).toContain('tool-body')
  })
  it('a card off the path stays closed', () => {
    const html = renderToStaticMarkup(createElement(ToolJumpContext.Provider, { value: jump(['t9']) }, createElement(ToolCard, { block, live: false })))
    expect(html).not.toContain('tool-body')
  })
  it('ancestor opens through the memo: the nested card is rendered; with another path it is not', () => {
    const item = reduceEvents(nested).items[0] as ChatItem & { kind: 'assistant' }
    const render = (path: string[]): string =>
      renderToStaticMarkup(createElement(ToolJumpContext.Provider, { value: jump(path) }, createElement(AssistantMessage, { item, live: false })))
    const open = render(['t1', 't2'])
    expect(open).toContain('tool-body')
    expect(open).toContain('data-tool-id="t2"')
    expect(render(['t9'])).not.toContain('data-tool-id="t2"')
  })
})

const task = (over: Partial<TaskView> = {}): TaskView => ({
  id: 'A',
  description: 'do it',
  state: 'running',
  startedAt: AT,
  endedAt: null,
  parentTaskId: null,
  toolUseId: null,
  subagentType: null,
  lastToolName: null,
  summary: null,
  usage: null,
  ...over
})
const row = (t: TaskView, note: string | null = null): string => renderToStaticMarkup(createElement(TaskRow, { task: t, depth: 1, note, onJump: () => undefined, onStop: () => undefined, caret: 'none', onToggle: () => undefined, extraMeta: [] }))

describe('TaskRow', () => {
  it('a caret button sits before the main part, not inside it; clicking is separate', () => {
    const html = renderToStaticMarkup(createElement(TaskRow, { task: task({ toolUseId: 't1' }), depth: 0, note: null, onJump: () => undefined, onStop: () => undefined, caret: 'collapsed', onToggle: () => undefined, extraMeta: ['2 subtasks'] }))
    expect(html).toContain('<button type="button" class="task-caret"')
    expect(html.indexOf('task-caret')).toBeLessThan(html.indexOf('task-row-main'))
    expect(html.indexOf('</button>')).toBeLessThan(html.indexOf('task-row-main'))
    expect(html).toContain('2 subtasks')
  })
  it('row button: with a toolUseId the main part is a button; without it, it is not', () => {
    expect(row(task({ toolUseId: 't1' }))).toContain('<button class="task-row-main"')
    expect(row(task({ toolUseId: null }))).not.toContain('<button class="task-row-main"')
    expect(row(task({ toolUseId: null }))).toContain('task-row-main')
  })
  it('carries the ids for the smoke and the join', () => {
    const html = row(task({ toolUseId: 't1' }))
    expect(html).toContain('data-task-id="A"')
    expect(html).toContain('data-tool-use-id="t1"')
  })
  it('Stop only on a running row, and not inside the main part', () => {
    const running = row(task({ toolUseId: 't1' }))
    expect(running).toContain('Stop')
    expect(running.indexOf('</button>')).toBeLessThan(running.indexOf('Stop'))
    expect(row(task({ state: 'completed', endedAt: AT }))).not.toContain('Stop')
  })
  it('shows the description, a placeholder when empty, the summary, the meta line and the note', () => {
    expect(row(task({ description: '' }))).toContain('(no description)')
    const html = row(task({ summary: 'halfway', subagentType: 'inner', lastToolName: 'Bash' }), 'Not in this chat.')
    expect(html).toContain('halfway')
    expect(html).toContain('inner · last: Bash')
    expect(html).toContain('Not in this chat.')
    expect(html).toContain('task-note')
  })
  it('indents by depth, at most 6 levels', () => {
    expect(renderToStaticMarkup(createElement(TaskRow, { task: task(), depth: 2, note: null, onJump: () => undefined, onStop: () => undefined, caret: 'none', onToggle: () => undefined, extraMeta: [] }))).toContain('28px')
    expect(renderToStaticMarkup(createElement(TaskRow, { task: task(), depth: 9, note: null, onJump: () => undefined, onStop: () => undefined, caret: 'none', onToggle: () => undefined, extraMeta: [] }))).toContain('84px')
  })
})
