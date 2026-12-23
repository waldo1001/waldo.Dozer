import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator, SessionSummary } from '../src/shared/contracts'
import type { RemoteStatus } from '../src/shared/remote'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { list: vi.fn(), startConversation: vi.fn() }, remote: {}, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined }) }))

import { openRoute } from '../src/renderer/src/remote/inlineModel'
import { dozerChats, operatorEntries } from '../src/renderer/src/operators/model'
import { OperatorsSectionView, type OperatorsSectionViewProps } from '../src/renderer/src/operators/OperatorsSection'
import { RemoteOperatorRows, type RemoteOperatorRowsProps } from '../src/renderer/src/operators/remote/RemoteOperatorRows'
import { remoteOperatorEntries, type RemoteOperatorEntry } from '../src/renderer/src/operators/remote/model'
import { summary } from './overviewHelpers'

// Slice 215b (B5.3 to B5.7): the remote rows of the Operators section, as markup and as a tree whose buttons are pressed.
const op = (over: Partial<Operator> = {}): Operator => ({
  id: 'o1',
  name: 'Test-Mini-Op',
  icon: null,
  color: null,
  profileId: 'p9',
  homePath: '/mini/op',
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T08:00:00.000Z',
  removedAt: null,
  ...over
})
const conv = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, title: `Talk ${id}`, projectPath: '/mini/op', ...over })
const entryOf = (state: RemoteOperatorEntry['state'] = 'open', live: SessionSummary[] = []): RemoteOperatorEntry => ({ hostId: 'h1', hostName: 'Mini', state, operator: op(), live })
const noop = (): void => undefined

function rowProps(entries: RemoteOperatorEntry[], over: Partial<RemoteOperatorRowsProps> = {}): RemoteOperatorRowsProps {
  return { entries, activeRemote: null, folded: new Set<string>(), pending: new Set<string>(), errors: new Map<string, string>(), onToggleFold: noop, onOpenSession: noop, onNewConversation: noop, onAttach: noop, ...over }
}

/** Every element that can be pressed: buttons and anything with an onClick, function components expanded. */
function buttons(node: ReactNode, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((n) => buttons(n, out))
  else if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode }
    if (typeof node.type === 'function') buttons((node.type as (p: unknown) => ReactNode)(node.props), out)
    else {
      if (node.type === 'button' || typeof (node.props as { onClick?: unknown }).onClick === 'function') out.push(node)
      buttons(props.children, out)
    }
  }
  return out
}
const byLabel = (list: ReactElement[], label: string): ReactElement => {
  const found = list.find((b) => (b.props as { 'aria-label'?: string })['aria-label'] === label)
  if (!found) throw new Error(`no button ${label}`)
  return found
}
const press = (button: ReactElement): void => (button.props as { onClick: () => void }).onClick()

function view(remote: RemoteOperatorRowsProps | undefined, over: Partial<OperatorsSectionViewProps> = {}): string {
  const props: OperatorsSectionViewProps = {
    entries: operatorEntries([], [], [], [], {}),
    dozer: dozerChats([], '/h/chat-cwd'),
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
    ...(remote ? { remote } : {}),
    ...over
  }
  return renderToStaticMarkup(createElement(OperatorsSectionView, props))
}

describe('a remote row (B5.3, B5.4)', () => {
  it('shows the name, the host tag `· Mini` and no settings menu', () => {
    const out = view(rowProps([entryOf()]))
    expect(out).toContain('Test-Mini-Op')
    expect(out).toContain('<span class="op-host">· Mini</span>')
    expect(out).not.toContain('Settings of Test-Mini-Op')
  })

  it('lists the live conversations under it, no Done group', () => {
    const out = view(rowProps([entryOf('open', [conv('a'), conv('b')])]))
    expect(out).toContain('Talk a')
    expect(out).toContain('Talk b')
    expect(out).not.toContain('Done (')
    expect(view(rowProps([entryOf('open', [conv('a')])], { folded: new Set(['h1:o1']) }))).not.toContain('Talk a')
  })

  it('the badge counts waiting conversations, else a dot for unread', () => {
    expect(view(rowProps([entryOf('open', [conv('a', { status: 'waiting' }), conv('b', { status: 'waiting' })])]))).toContain('title="2 waiting"')
    const unread = view(rowProps([entryOf('open', [conv('a', { unread: true })])]))
    expect(unread).toContain('aria-label="Unread"')
    expect(view(rowProps([entryOf('open', [conv('a')])]))).not.toContain('aria-label="Unread"')
  })

  it('the header count is the local operators plus Dozer plus the remote entries', () => {
    expect(view(rowProps([entryOf(), { ...entryOf(), operator: op({ id: 'o2', name: 'Other' }) }]))).toContain('aria-label="3 open"')
  })

  it('a click on a conversation opens it by host and session, and the route is remote-session', () => {
    const onOpenSession = vi.fn()
    const list = buttons(RemoteOperatorRows(rowProps([entryOf('open', [conv('s1')])], { onOpenSession })))
    const row = list.find((b) => JSON.stringify((b.props as { children?: unknown }).children).includes('Talk s1'))!
    press(row)
    expect(onOpenSession).toHaveBeenCalledWith('h1', 's1')
    const detached: RemoteStatus = { supported: true, state: 'detached', showsHost: false, hostId: null, name: null, error: null, detail: null, localWaiting: 0 }
    expect(openRoute({ hostId: 'h1', sessionId: 's1' }, detached)).toEqual({ kind: 'remote-session', hostId: 'h1', sessionId: 's1' })
  })

  it('New conversation calls back with the host and the operator', () => {
    const onNewConversation = vi.fn()
    press(byLabel(buttons(RemoteOperatorRows(rowProps([entryOf()], { onNewConversation }))), 'New conversation with Test-Mini-Op on Mini'))
    expect(onNewConversation).toHaveBeenCalledWith('h1', 'o1')
  })

  it('a click on the name attaches the window to that Mac', () => {
    const onAttach = vi.fn()
    press(byLabel(buttons(RemoteOperatorRows(rowProps([entryOf()], { onAttach }))), 'Switch to Mini for Test-Mini-Op'))
    expect(onAttach).toHaveBeenCalledWith('h1')
  })

  it('every remote New conversation is disabled while a start is pending (the start dialog is one object), none otherwise', () => {
    const second = { ...entryOf(), hostId: 'h2', hostName: 'Studio', operator: op({ id: 'o2', name: 'Other' }) }
    const busy = renderToStaticMarkup(RemoteOperatorRows(rowProps([entryOf(), second], { pending: new Set(['h1:o1']) })))
    expect(busy).toMatch(/<button[^>]*aria-label="New conversation with Test-Mini-Op on Mini"[^>]*disabled=""/)
    expect(busy).toMatch(/<button[^>]*aria-label="New conversation with Other on Studio"[^>]*disabled=""/)
    const idle = renderToStaticMarkup(RemoteOperatorRows(rowProps([entryOf(), second])))
    expect(idle).not.toContain('disabled=""')
  })

  it('a failed start shows under the row in form-error', () => {
    const out = renderToStaticMarkup(RemoteOperatorRows(rowProps([entryOf()], { errors: new Map([['h1:o1', 'Unknown operator.']]) })))
    expect(out).toContain('<p class="form-error" role="alert">Unknown operator.</p>')
  })

  it('the open remote conversation is marked selected', () => {
    const out = renderToStaticMarkup(RemoteOperatorRows(rowProps([entryOf('open', [conv('a'), conv('b')])], { activeRemote: { hostId: 'h1', sessionId: 'b' } })))
    expect(out.match(/sp-session selected/g)).toHaveLength(1)
    expect(out.indexOf('Talk b')).toBeGreaterThan(out.indexOf('sp-session selected'))
  })

  it('the entries come from the model: the remote rows of a group and its open conversations', () => {
    const entries = remoteOperatorEntries([{ hostId: 'h1', name: 'Mini', state: 'open', operators: [op()] }], [{ hostId: 'h1', name: 'Mini', state: 'open', sessions: [conv('a')], more: 0 }])
    expect(view(rowProps(entries))).toContain('Talk a')
  })
})

describe('an unreachable or connecting host (B5.7)', () => {
  it('dims the row, disables New conversation and says why in the title', () => {
    const out = view(rowProps([entryOf('unreachable')]))
    expect(out).toContain('op-remote-off')
    expect(out).toContain('title="Mini is not reachable."')
    expect(out).toMatch(/<button[^>]*aria-label="New conversation with Test-Mini-Op on Mini"[^>]*disabled=""/)
  })

  it('a connecting host says so, and an open host is not dimmed', () => {
    expect(view(rowProps([entryOf('connecting')]))).toContain('title="Connecting to Mini..."')
    const open = view(rowProps([entryOf('open')]))
    expect(open).not.toContain('op-remote-off')
    expect(open).not.toMatch(/<button[^>]*aria-label="New conversation with Test-Mini-Op on Mini"[^>]*disabled=""/)
  })
})
