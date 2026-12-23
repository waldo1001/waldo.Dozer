import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { list: vi.fn(), startConversation: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined }) }))

import { doneGroupOf, dozerChats, operatorEntries } from '../src/renderer/src/operators/model'
import { OperatorsSectionView, type OperatorsSectionViewProps } from '../src/renderer/src/operators/OperatorsSection'
import { summary } from './overviewHelpers'
import { makeAccount, makeProfile } from './authFakes'

// Slice 219a: Operators polish (keyboard access to Dozer, a Done group that folds while selected).
const CHAT = '/h/chat-cwd'
const operator: Operator = {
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
const dozerDoneChat = summary({ id: 'd1', title: 'Dozer chat', projectPath: CHAT, assistant: true, status: 'done' })
const tankDone = summary({ id: 's1', title: 'Tank talk', projectPath: '/h/tank', status: 'done' })
const noop = (): void => undefined

function render(list: Operator[], summaries: ReturnType<typeof summary>[], over: Partial<OperatorsSectionViewProps> = {}): string {
  const profiles = [makeProfile({ id: 'p1', name: 'Test-Op', icon: 'T', accountId: 'a1' })]
  const props: OperatorsSectionViewProps = {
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
  return renderToStaticMarkup(createElement(OperatorsSectionView, props))
}

const caretOf = (html: string, name: string): string => html.match(new RegExp(`<button[^>]*class="sp-expand"[^>]*aria-label="(Expand|Collapse) ${name}"[^>]*>`))?.[0] ?? ''

describe('keyboard access to Dozer (B1)', () => {
  it('T1: the name Dozer is a button with the label Open Dozer, not a clickable div', () => {
    const html = render([], [])
    expect(html).toMatch(/<button[^>]*aria-label="Open Dozer"[^>]*><span class="sp-title">Dozer<\/span><\/button>/)
    expect(html).not.toContain('<div class="sp-name op-name"')
  })
})

describe('a Done group folds while selected (B2; slice 231: the caret)', () => {
  it("T2: Dozer's Done chats stay hidden while collapsed, with its chat selected", () => {
    const html = render([], [dozerDoneChat], { activeId: 'd1' })
    expect(caretOf(html, 'Dozer')).toContain('aria-expanded="false"')
    expect(html).not.toContain('sp-session done')
  })

  it("T3: an operator's Done conversations stay hidden while collapsed, with one selected", () => {
    const html = render([operator], [tankDone], { activeId: 's1' })
    expect(caretOf(html, 'Tank')).toContain('aria-expanded="false"')
    expect(html).not.toContain('sp-session done')
  })

  it('T4: expanded, the selected row shows and is marked', () => {
    const html = render([operator], [tankDone], { activeId: 's1', expanded: new Set(['o1']) })
    expect(caretOf(html, 'Tank')).toContain('aria-expanded="true"')
    expect(html).toContain('class="sp-session done selected"')
    expect(html).toContain('Tank talk')
  })
})

describe('doneGroupOf (B2.2)', () => {
  const entries = [{ operator, done: [tankDone] }]

  it('T5: finds the group that holds the selection, else null', () => {
    expect(doneGroupOf('d1', entries, [dozerDoneChat])).toEqual({ kind: 'dozer' })
    expect(doneGroupOf('s1', entries, [])).toEqual({ kind: 'operator', operatorId: 'o1' })
    expect(doneGroupOf('a-live-id', entries, [dozerDoneChat])).toBeNull()
    expect(doneGroupOf('unknown', [], [])).toBeNull()
    expect(doneGroupOf(null, entries, [dozerDoneChat])).toBeNull()
  })

  it('T6: Dozer is checked first', () => {
    expect(doneGroupOf('s1', entries, [{ id: 's1' }])).toEqual({ kind: 'dozer' })
  })
})
