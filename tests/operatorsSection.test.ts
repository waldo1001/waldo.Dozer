import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { list: vi.fn(), startConversation: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined }) }))

import { OperatorsSectionView, type OperatorsSectionViewProps } from '../src/renderer/src/operators/OperatorsSection'
import { dozerChats, operatorEntries } from '../src/renderer/src/operators/model'
import { summary } from './overviewHelpers'
import { makeAccount, makeProfile } from './authFakes'

// Slice 210b (B5.3): the Operators section, as static markup of its view.
const op = (over: Partial<Operator> = {}): Operator => ({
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
  removedAt: null,
  ...over
})
const noop = (): void => undefined
const inTank = (id: string, over = {}) => summary({ id, title: `Talk ${id}`, projectPath: '/h/tank', ...over })

function render(list: Operator[], summaries: ReturnType<typeof summary>[] = [], over: Partial<OperatorsSectionViewProps> = {}, profiles = [makeProfile({ id: 'p1', name: 'Test-Op', icon: 'T', accountId: 'a1' })]): string {
  const entries = operatorEntries(list, summaries, profiles, [makeAccount({ id: 'a1' })], {})
  const props: OperatorsSectionViewProps = {
    entries,
    dozer: dozerChats(summaries, '/h/chat-cwd'),
    showsHost: false,
    activeId: null,
    activeOperatorId: null,
    folded: new Set<string>(),
    doneOpen: new Set<string>(),
    dozerDoneOpen: false,
    onToggleFold: noop,
    onToggleDone: noop,
    onToggleDozerDone: noop,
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

describe('OperatorsSectionView (B5.3)', () => {
  it('the header reads Operators with the count and has the New operator button', () => {
    const out = render([op(), op({ id: 'o2', name: 'Link', homePath: '/h/link' })])
    expect(out).toContain('aria-label="Operators"')
    expect(out).toContain('Operators')
    expect(out).toContain('aria-label="3 open"') // two own operators plus the built-in Dozer (210c)
    expect(out).toMatch(/<button[^>]*title="New operator"[^>]*aria-label="New operator"|<button[^>]*aria-label="New operator"[^>]*title="New operator"/)
  })

  it('a row has the name, the two buttons and the caret', () => {
    const out = render([op()])
    expect(out).toContain('Tank')
    expect(out).toContain('aria-label="New conversation with Tank"')
    expect(out).toContain('aria-label="Settings of Tank"')
    expect(out).toContain('aria-label="Collapse Tank"')
    expect(out).toContain('class="sp-space"')
  })

  it('live conversations show under the row; a folded operator hides them but keeps the badge', () => {
    const list = [inTank('a', { status: 'waiting' })]
    expect(render([op()], list)).toContain('Talk a')
    const folded = render([op()], list, { folded: new Set(['o1']) })
    expect(folded).not.toContain('Talk a')
    expect(folded).toContain('aria-label="Expand Tank"')
    expect(folded).toContain('section-count')
  })

  it('two waiting conversations show the count 2 with the title', () => {
    const out = render([op()], [inTank('a', { status: 'waiting' }), inTank('b', { status: 'waiting' })])
    expect(out).toContain('title="2 waiting"')
    expect(out).toMatch(/<span class="section-count" title="2 waiting">2<\/span>/)
  })

  it('an unread conversation shows the dot, and waiting wins over unread', () => {
    const unread = render([op()], [inTank('a', { status: 'idle', unread: true })])
    expect(unread).toContain('panel-tab-dot')
    expect(unread).toContain('aria-label="Unread"')
    const both = render([op()], [inTank('a', { status: 'waiting' }), inTank('b', { status: 'idle', unread: true })])
    expect(both).not.toContain('panel-tab-dot')
    expect(render([op()], [inTank('a')])).not.toContain('panel-tab-dot')
  })

  it('a warning disables New conversation, which shows the warning as its title, and shows !', () => {
    const out = render([op()], [], {}, [])
    expect(out).toContain('class="sch-warn" title="Profile deleted">!</span>')
    expect(out).toMatch(/<button[^>]*aria-label="New conversation with Tank"[^>]*disabled=""/)
    expect(out).toMatch(/<button[^>]*title="Profile deleted"[^>]*aria-label="New conversation with Tank"|<button[^>]*aria-label="New conversation with Tank"[^>]*title="Profile deleted"/)
    expect(render([op()])).not.toContain('sch-warn')
  })

  it('the selected settings route marks the head selected', () => {
    expect(render([op()], [], { activeOperatorId: 'o1' })).toContain('class="sp-head selected"')
    expect(render([op()])).toContain('class="sp-head"')
  })

  it('Done is folded by default, opens with its rows, and offers the Archive link past 50', () => {
    const done = Array.from({ length: 51 }, (_, i) => inTank(`d${i}`, { status: 'done', title: `Old ${i}`, startedAt: `2026-12-01T00:00:${String(i).padStart(2, '0')}.000Z` }))
    const closed = render([op()], done)
    expect(closed).toContain('Done (51)')
    expect(closed).not.toContain('Old 50')
    const open = render([op()], done, { doneOpen: new Set(['o1']) })
    expect(open).toContain('Old 50')
    expect(open).toContain('Show all 51 in Archive')
    expect(render([op()], done.slice(0, 50), { doneOpen: new Set(['o1']) })).not.toContain('in Archive')
  })

  it('a Done row from outside Dozer carries the history marker, one of Dozer does not', () => {
    const list = [inTank('ext', { status: 'done', origin: 'external', title: 'From outside' }), inTank('own', { status: 'done', title: 'Made here' })]
    const out = render([op()], list, { doneOpen: new Set(['o1']) })
    expect(out).toContain('<span class="sp-marker" title="From before Dozer or from outside it: opens read-only">history</span>')
    expect(out.match(/class="sp-marker"/g)).toHaveLength(1)
    expect(out.indexOf('From outside')).toBeLessThan(out.indexOf('class="sp-marker"'))
  })

  it('while the window shows another Mac it lists that Mac\'s operators without the built-in Dozer (slice 215b, B2.1)', () => {
    const out = render([op()], [], { showsHost: true })
    expect(out).toContain('Settings of Tank')
    expect(out).not.toContain('op-dozer')
    expect(out).toContain('aria-label="1 open"')
  })

  it('with no operator only the header and the built-in Dozer block show (210c)', () => {
    const out = render([])
    expect(out).toContain('Operators')
    expect(out.match(/class="sp-space/g)).toHaveLength(1)
    expect(out).not.toContain('New conversation with')
  })
})
