import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({
  api: {
    files: { reveal: vi.fn(), openInVsCode: vi.fn() },
    panel: { environment: vi.fn(), context: vi.fn(), connectors: vi.fn(), tasks: vi.fn(), stopTask: vi.fn() },
    on: () => () => undefined
  }
}))

import type { TaskView } from '../src/shared/contracts'
import type { PanelController } from '../src/renderer/src/panel/RightPanel'
import { RightPanel } from '../src/renderer/src/panel/RightPanel'
import { OverviewTab } from '../src/renderer/src/panel/overview/OverviewTab'
import { TasksSectionView, type TasksSectionViewProps } from '../src/renderer/src/panel/overview/Tasks'

const AT = '2026-11-10T10:00:00.000Z'
const task = (id: string, over: Partial<TaskView> = {}): TaskView => ({
  id,
  description: id,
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
const fin = (id: string, parent: string | null = null): TaskView => task(id, { state: 'completed', endedAt: AT, parentTaskId: parent })
const view = (over: Partial<TasksSectionViewProps>): string =>
  renderToStaticMarkup(
    createElement(TasksSectionView, {
      tasks: [],
      folded: false,
      onToggleFold: () => {},
      expanded: new Set<string>(),
      onToggleTask: () => {},
      notes: new Set<string>(),
      error: null,
      onJump: () => {},
      onStop: () => {},
      ...over
    })
  )
const three = [task('A'), task('B'), fin('C')]
const count = (s: string, needle: string): number => s.split(needle).length - 1

describe('TasksSectionView (slice 60a)', () => {
  it('no tasks: nothing', () => expect(view({ tasks: [] })).toBe(''))
  it('folded: only the head', () => {
    const html = view({ tasks: three, folded: true })
    expect(html).toContain('tasks-section')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('▸')
    expect(html).toContain('Tasks')
    expect(html).toContain('2 running · 1 finished')
    expect(html).not.toContain('task-row')
  })
  it('open: same summary, scroll area and rows', () => {
    const html = view({ tasks: three })
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('▾')
    expect(html).toContain('2 running · 1 finished')
    expect(html).toContain('tasks-scroll')
    expect(html).toContain('task-row')
  })
  it('a running parent is collapsed behind a caret with its collapsed meta', () => {
    const html = view({ tasks: [task('A'), task('B', { parentTaskId: 'A' })] })
    expect(count(html, 'class="task-row ')).toBe(1)
    expect(html).toContain('class="task-caret"')
    expect(html).toContain('aria-expanded="false" aria-label="Toggle subtasks"')
    expect(html).toContain('1 subtask · 1 running')
    expect(html).not.toContain('data-task-id="B"')
  })
  it('expanded: rows A and B, caret open, B has a spacer, no subtask text', () => {
    const html = view({ tasks: [task('A'), task('B', { parentTaskId: 'A' })], expanded: new Set(['A']) })
    expect(count(html, 'class="task-row ')).toBe(2)
    expect(html).toContain('aria-expanded="true" aria-label="Toggle subtasks"')
    expect(html).toContain('task-caret-spacer')
    expect(html).not.toContain('subtask ·')
    expect(html).not.toContain('1 subtask')
  })
  it('a finished tree sits in the closed finished fold, children collapsed', () => {
    const html = view({ tasks: [fin('F'), fin('G', 'F')] })
    expect(html).toContain('task-finished')
    expect(html).toContain('2 finished</summary>')
    expect(html).toContain('data-task-id="F"')
    expect(html).toContain('task-caret')
    expect(html).not.toContain('data-task-id="G"')
  })
})

describe('placement (60a B1)', () => {
  const controller = {
    state: { open: true, width: 340, tab: 'terminal' },
    openTerminal: () => {},
    toggle: () => {},
    setWidth: () => {},
    shownWidth: 340,
    visible: true,
    visibleIfOpened: () => true
  } as unknown as PanelController
  it('tasks render after the panel body and before usage', () => {
    const out = renderToStaticMarkup(
      createElement(RightPanel, { controller, tasks: createElement('i', { id: 't' }), usage: createElement('i', { id: 'u' }), overview: null, files: null, terminal: createElement('b', { id: 'body' }) })
    )
    expect(out.endsWith('<i id="t"></i><i id="u"></i></aside>')).toBe(true)
    // the panel body (with the terminal pane) closes before the tasks block
    expect(out.indexOf('id="body"')).toBeLessThan(out.indexOf('id="t"'))
  })
  it('the Overview tab no longer holds Tasks', () => {
    const html = renderToStaticMarkup(
      createElement(OverviewTab, { sessionId: 's1', projectPath: '/p/alpha', profileName: 'Test-P', accountLabel: 'Test-A', accountConfigDir: null })
    )
    expect(html).not.toContain('>Tasks<')
    expect(html).not.toContain('task-')
  })
})
