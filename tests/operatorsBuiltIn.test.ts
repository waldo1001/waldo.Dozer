import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { list: vi.fn(), startConversation: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined }) }))

import { ASSISTANT_TITLE } from '../src/shared/assistant'
import { chatRowTitle, chatsOf } from '../src/renderer/src/chats/model'
import { dozerChats, operatorEntries } from '../src/renderer/src/operators/model'
import { OperatorsSectionView, type OperatorsSectionViewProps } from '../src/renderer/src/operators/OperatorsSection'
import { summary } from './overviewHelpers'
import { makeAccount, makeProfile } from './authFakes'

// Slice 210c (B10): the built-in operator Dozer.
const CHAT = '/h/chat-cwd'
const chat = (id: string, over = {}) => summary({ id, title: `Chat ${id}`, projectPath: CHAT, ...over })
const assistantChat = (id: string, over = {}) => chat(id, { assistant: true, title: `Stored ${id}`, ...over })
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

function render(list: Operator[], summaries: ReturnType<typeof summary>[] = [], over: Partial<OperatorsSectionViewProps> = {}): string {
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

describe('the name', () => {
  it('ASSISTANT_TITLE is Dozer, and an Assistant row reads Dozer whatever its stored title', () => {
    expect(ASSISTANT_TITLE).toBe('Dozer')
    expect(chatRowTitle(assistantChat('a'))).toBe('Dozer')
  })
})

describe('chatsOf and dozerChats (B10.2, B10.3)', () => {
  it('chatsOf leaves out an assistant chat', () => {
    const { live, done, doneCount } = chatsOf([chat('c1'), assistantChat('a1'), assistantChat('a2', { status: 'done' })], CHAT)
    expect(live.map((s) => s.id)).toEqual(['c1'])
    expect(done).toEqual([])
    expect(doneCount).toBe(0)
  })

  it('chatsOf keeps the assistant chats when asked to (a window that shows another Mac has no Operators section)', () => {
    expect(chatsOf([chat('c1'), assistantChat('a1')], CHAT, true).live.map((s) => s.id).sort()).toEqual(['a1', 'c1'])
  })

  it('dozerChats returns the assistant chats, live and done, and nothing else', () => {
    const list = [chat('c1'), assistantChat('a1'), assistantChat('a2', { status: 'done' }), summary({ id: 'p', assistant: true, projectPath: '/h/other' })]
    const { live, done, doneCount } = dozerChats(list, CHAT)
    expect(live.map((s) => s.id)).toEqual(['a1'])
    expect(done.map((s) => s.id)).toEqual(['a2'])
    expect(doneCount).toBe(1)
  })

  it('dozerChats puts the newest live chat first and cuts Done to 50 with the total in doneCount', () => {
    const old = assistantChat('old', { startedAt: '2026-12-01T00:00:00.000Z' })
    const fresh = assistantChat('fresh', { startedAt: '2026-12-02T00:00:00.000Z' })
    expect(dozerChats([old, fresh], CHAT).live.map((s) => s.id)).toEqual(['fresh', 'old'])
    const done = Array.from({ length: 51 }, (_, i) => assistantChat(`d${i}`, { status: 'done', startedAt: `2026-12-01T00:00:${String(i).padStart(2, '0')}.000Z` }))
    const result = dozerChats(done, CHAT)
    expect(result.done).toHaveLength(50)
    expect(result.doneCount).toBe(51)
    expect(result.done[0]?.id).toBe('d50')
  })
})

describe('the Dozer block of the section (B10.4, B10.5)', () => {
  it('the section starts with a Dozer block that has no sp-act buttons, before the operators', () => {
    const out = render([op()])
    const dozerAt = out.indexOf('>Dozer<')
    expect(dozerAt).toBeGreaterThan(-1)
    expect(dozerAt).toBeLessThan(out.indexOf('>Tank<'))
    const first = out.indexOf('class="sp-space')
    const block = out.slice(first, out.indexOf('class="sp-space', first + 1))
    expect(block).toContain('Dozer')
    expect(block).not.toContain('sp-act')
    expect(block).toContain('sp-expand')
    expect(out).toContain('aria-label="New conversation with Tank"')
  })

  it('the header count is the own operators plus one', () => {
    expect(render([op(), op({ id: 'o2', name: 'Link', homePath: '/h/link' })])).toContain('aria-label="3 open"')
    expect(render([])).toContain('aria-label="1 open"')
  })

  it('its chats show under it with their own titles, live first, then Done under the caret', () => {
    const list = [assistantChat('a1'), assistantChat('a2', { status: 'done' })]
    const out = render([], list)
    expect(out).toContain('<span class="sp-session-title">Stored a1</span>')
    expect(out).not.toContain('sp-session-title">Dozer<')
    expect(out).not.toContain('Stored a2')
    const open = render([], list, { expanded: new Set(['dozer']) })
    expect(open).toContain('Done (1)')
    expect(open.indexOf('Stored a1')).toBeLessThan(open.indexOf('Stored a2'))
  })

  it('the badge follows the operator rule over its live chats', () => {
    expect(render([], [assistantChat('a1', { status: 'waiting' }), assistantChat('a2', { status: 'waiting' })])).toMatch(/<span class="section-count" title="2 waiting">2<\/span>/)
    expect(render([], [assistantChat('a1', { unread: true })])).toContain('panel-tab-dot')
    expect(render([], [assistantChat('a1')])).not.toContain('panel-tab-dot')
  })

  it('past 50 Done chats the Archive link shows', () => {
    const done = Array.from({ length: 51 }, (_, i) => assistantChat(`d${i}`, { status: 'done', startedAt: `2026-12-01T00:00:${String(i).padStart(2, '0')}.000Z` }))
    expect(render([], done, { expanded: new Set(['dozer']) })).toContain('Show all 51 in Archive')
  })

  it('with no own operator the note shows, with one it does not', () => {
    const note = 'Dozer is your first operator. Press + to make your own.'
    expect(render([])).toContain(`<p class="sidebar-note">${note}</p>`)
    expect(render([op()])).not.toContain(note)
  })

  it('shows no Dozer row while the window shows another Mac (decision 1726, slice 215b)', () => {
    const out = render([], [assistantChat('a1')], { showsHost: true })
    expect(out).toContain('aria-label="Operators"')
    expect(out).not.toContain('op-dozer')
    expect(out).not.toContain('Dozer is your first operator')
  })
})
