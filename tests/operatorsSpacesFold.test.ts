import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { list: vi.fn(), startConversation: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined }) }))

import { NestedRows } from '../src/renderer/src/nested/NestedRows'
import { DOZER_BLOCK_ID, dozerChats, operatorEntries } from '../src/renderer/src/operators/model'
import { OperatorsSectionView, type OperatorsSectionViewProps } from '../src/renderer/src/operators/OperatorsSection'
import { autoExpand } from '../src/renderer/src/spaces/model'
import { summary } from './overviewHelpers'
import { makeAccount, makeProfile } from './authFakes'

// Slice 231: every block of the Operators section folds like a space.
const CHAT = '/h/chat-cwd'
const assistantChat = (id: string, over = {}) => summary({ id, title: `Stored ${id}`, projectPath: CHAT, assistant: true, ...over })
const inTank = (id: string, over = {}) => summary({ id, title: `Talk ${id}`, projectPath: '/h/tank', ...over })
const tank: Operator = {
  id: 'o1',
  name: 'Tank',
  icon: null,
  color: null,
  profileId: 'p1',
  homePath: '/h/tank',
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T08:00:00.000Z',
  removedAt: null
}
const noop = (): void => undefined

function propsOf(list: Operator[], summaries: ReturnType<typeof summary>[] = [], over: Partial<OperatorsSectionViewProps> = {}): OperatorsSectionViewProps {
  const profiles = [makeProfile({ id: 'p1', name: 'Test-Op', icon: 'T', accountId: 'a1' })]
  return {
    entries: operatorEntries(list, summaries, profiles, [makeAccount({ id: 'a1' })], {}),
    dozer: dozerChats(summaries, CHAT),
    showsHost: false,
    activeId: null,
    activeOperatorId: null,
    expanded: new Set<string>(),
    onToggleExpanded: noop,
    onMarkDone: noop,
    doneBusy: new Set<string>(),
    doneNotes: new Map<string, string>(),
    onOpenDozer: noop,
    onArchiveDozer: noop,
    onNew: noop,
    onNewConversation: noop,
    onSettings: noop,
    onSelect: noop,
    onSelectDone: noop,
    onArchive: noop,
    ...over
  }
}
const render = (...args: Parameters<typeof propsOf>): string => renderToStaticMarkup(createElement(OperatorsSectionView, propsOf(...args)))
const expandButton = (html: string, label: string): string => html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? ''

const open = assistantChat('a', { title: 'Fix the tunnel' })
const done = assistantChat('d', { title: 'Old talk', status: 'done' })

describe('the Dozer block (rules 3 to 5)', () => {
  it('T1: collapsed Dozer still shows its open chats', () => {
    const html = render([], [open, done])
    expect(html).toContain('aria-label="Expand Dozer"')
    expect(html).toContain('▸')
    expect(html).toContain('Fix the tunnel')
    expect(html).not.toContain('Done (')
  })

  it('T2: its open rows have the Done check', () => {
    const html = render([], [open, done])
    expect(html).toContain('class="sp-done-btn"')
    expect(html).toContain('aria-label="Mark done"')
  })

  it("T3: a working chat's check is disabled", () => {
    const html = render([], [assistantChat('a', { status: 'running' })])
    expect(html).toContain('aria-label="Only a session that is not working can be marked done"')
    expect(html).toContain('disabled=""')
  })

  it('T4: a busy chat reads Marking done…', () => {
    expect(render([], [open], { doneBusy: new Set(['a']) })).toContain('aria-label="Marking done…"')
  })

  it('T5: expanded Dozer shows the history under the label Done (n)', () => {
    const html = render([], [done], { expanded: new Set(['dozer']) })
    expect(html).toContain('aria-label="Collapse Dozer"')
    expect(html).toContain('class="sp-done-label">Done (1)<')
    expect(html).toContain('Old talk')
    expect(html).not.toContain('sp-done-toggle')
  })

  it('T6: Dozer rows no longer read Dozer', () => {
    expect(render([], [open])).not.toContain('sp-session-title">Dozer<')
  })

  it('T7: with no Done chats the caret is disabled', () => {
    expect(expandButton(render([], [open]), 'Expand Dozer')).toContain('disabled=""')
  })
})

describe('an own operator (P1)', () => {
  it('T8: the same rules', () => {
    const list = [inTank('a'), inTank('d', { status: 'done' })]
    const closed = render([tank], list)
    expect(closed).toContain('Talk a')
    expect(closed).toContain('aria-label="Expand Tank"')
    expect(closed).not.toContain('Talk d')
    const opened = render([tank], list, { expanded: new Set(['o1']) })
    expect(opened).toContain('Talk d')
    expect(opened).toContain('Done (1)')
  })
})

describe('the note under a block (rule 4)', () => {
  it('T9: a failed Done check shows as an alert', () => {
    const html = render([], [], { doneNotes: new Map([['dozer', 'Could not mark 1 session done: boom']]) })
    expect(html).toMatch(/<p class="sidebar-note sp-done-error" role="alert">Could not mark 1 session done: boom<\/p>/)
  })
})

type Props = Record<string, unknown> & { children?: ReactNode }
function elements(node: ReactNode): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement<Props>(node)) return []
  return [node, ...elements(node.props.children)]
}
const click = (el: ReactElement<Props> | undefined): void => (el?.props.onClick as () => void)()
const classes = (el: ReactElement<Props>): string[] => String(el.props.className ?? '').split(' ')

describe('clicks', () => {
  it('T10: the caret toggles, the names open, and a Done check carries the block id', () => {
    const onToggleExpanded = vi.fn()
    const onOpenDozer = vi.fn()
    const onSettings = vi.fn()
    const onMarkDone = vi.fn()
    const tree = OperatorsSectionView(propsOf([tank], [open, done, inTank('a')], { onToggleExpanded, onOpenDozer, onSettings, onMarkDone }))
    const blocks = elements(tree).filter((e) => classes(e).includes('sp-space'))
    const dozerBlock = elements(blocks[0])
    const tankBlock = elements(blocks[1])
    click(dozerBlock.find((e) => e.props['aria-label'] === 'Expand Dozer'))
    expect(onToggleExpanded).toHaveBeenCalledWith('dozer')
    click(dozerBlock.find((e) => classes(e).includes('sp-name')))
    expect(onOpenDozer).toHaveBeenCalledTimes(1)
    click(tankBlock.find((e) => classes(e).includes('sp-name')))
    expect(onSettings).toHaveBeenCalledWith('o1')
    expect(onToggleExpanded).toHaveBeenCalledTimes(1)
    const rows = dozerBlock.find((e) => e.type === NestedRows)
    ;(rows?.props.onMarkDone as (id: string) => void)('a')
    expect(onMarkDone).toHaveBeenCalledWith('dozer', 'a')
  })
})

describe('DOZER_BLOCK_ID with autoExpand (rule 6)', () => {
  it('T11: a selected Done chat expands Dozer once', () => {
    const blocks = [{ path: DOZER_BLOCK_ID, done: [summary({ id: 'd' })] }]
    const first = autoExpand({ expanded: new Set(), lastAuto: null }, blocks, 'd')
    expect(first.expanded.has('dozer')).toBe(true)
    expect(autoExpand(first, blocks, 'd')).toBe(first)
  })
})
