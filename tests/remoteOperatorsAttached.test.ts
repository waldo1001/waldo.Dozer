import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator } from '../src/shared/contracts'

const hoisted = vi.hoisted(() => ({
  showsHost: true,
  summaries: [] as unknown[]
}))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { list: vi.fn(), startConversation: vi.fn() }, remote: {}, sessions: {}, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({
  useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined, select: () => undefined, state: { route: { kind: 'x' }, profiles: [], accounts: [] } })
}))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({
  useOverview: () => ({ summaries: hoisted.summaries, selectedId: null, selectSession: () => undefined, openNewChat: () => undefined, chatFolder: '/h/chat-cwd', accounts: [] })
}))
vi.mock('../src/renderer/src/remote/useRemote', () => ({
  useRemote: () => ({ status: { supported: true, state: 'attached', showsHost: hoisted.showsHost, hostId: 'h1', name: 'Mini', error: null, detail: null, localWaiting: 0 }, hosts: [], loaded: true })
}))
vi.mock('../src/renderer/src/sessionLinks/useSessionRowMenu', () => ({ useSessionRowMenu: () => ({ open: () => undefined, element: null }) }))

import { ChatsSection } from '../src/renderer/src/chats/ChatsSection'
import { NewOperatorDialogView, type NewOperatorDialogViewProps } from '../src/renderer/src/operators/NewOperatorDialog'
import { OperatorsSectionView, type OperatorsSectionViewProps } from '../src/renderer/src/operators/OperatorsSection'
import { dozerChats, operatorEntries } from '../src/renderer/src/operators/model'
import { RemoteOperatorRows } from '../src/renderer/src/operators/remote/RemoteOperatorRows'
import type { RemoteOperatorEntry } from '../src/renderer/src/operators/remote/model'
import { summary } from './overviewHelpers'
import { makeAccount, makeProfile } from './authFakes'

// Slice 215b (B2): the window shows another Mac, so the Operators section is that Mac's.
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
const remoteEntry: RemoteOperatorEntry = { hostId: 'h2', hostName: 'Studio', state: 'open', operator: op({ id: 'o9', name: 'Faraway' }), live: [] }

function render(showsHost: boolean, withRemote: boolean): string {
  const profiles = [makeProfile({ id: 'p1', name: 'Test-Op', icon: 'T', accountId: 'a1' })]
  const props: OperatorsSectionViewProps = {
    entries: operatorEntries([op()], [], profiles, [makeAccount({ id: 'a1' })], {}),
    dozer: dozerChats([], '/h/chat-cwd'),
    showsHost,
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
    ...(withRemote ? { remote: { entries: [remoteEntry], activeRemote: null, folded: new Set<string>(), pending: new Set<string>(), errors: new Map<string, string>(), onToggleFold: noop, onOpenSession: noop, onNewConversation: noop, onAttach: noop } } : {})
  }
  return renderToStaticMarkup(createElement(OperatorsSectionView, props))
}

describe('the Operators section while the window shows a host (B2.1)', () => {
  it('renders the operators of the list, no Dozer row and no remote rows', () => {
    const out = render(true, true)
    expect(out).toContain('aria-label="Operators"')
    expect(out).toContain('Tank')
    expect(out).toContain('Settings of Tank')
    expect(out).not.toContain('op-dozer')
    expect(out).not.toContain('Faraway')
    expect(out).not.toContain('op-host')
  })

  it('the count is the host operators only', () => {
    expect(render(true, true)).toContain('aria-label="1 open"')
  })

  it('on this Mac the same props show Dozer and the remote rows', () => {
    const out = render(false, true)
    expect(out).toContain('op-dozer')
    expect(out).toContain('Faraway')
    expect(out).toContain('· Studio')
  })

  it('the remote rows component alone renders nothing for no entries', () => {
    expect(renderToStaticMarkup(createElement('div', null, RemoteOperatorRows({ entries: [], activeRemote: null, folded: new Set(), pending: new Set(), errors: new Map(), onToggleFold: noop, onOpenSession: noop, onNewConversation: noop, onAttach: noop })))).toBe('<div></div>')
  })
})

describe('the New operator dialog while the window shows a host (B2.2)', () => {
  const dialog = (hostName: string | null): string => {
    const props: NewOperatorDialogViewProps = {
      options: [makeProfile({ id: 'p1', name: 'Test-Op', accountId: 'a1' })],
      values: { name: 'X', profileId: 'p1', icon: '', color: null, instructions: '', useExisting: false, folder: '' },
      advancedOpen: true,
      busy: false,
      error: null,
      hostName,
      onChange: noop,
      onBrowse: noop,
      onToggleAdvanced: noop,
      onSubmit: noop,
      onClose: noop
    }
    return renderToStaticMarkup(createElement(NewOperatorDialogView, props))
  }

  it('Use an existing folder is disabled with Not available on Mini.', () => {
    const out = dialog('Mini')
    expect(out).toMatch(/<label class="ns-check" title="Not available on Mini\."><input type="checkbox"[^>]*disabled=""/)
  })

  it('on this Mac it is enabled and has no such title', () => {
    const out = dialog(null)
    expect(out).not.toContain('Not available on')
    expect(out).not.toMatch(/<input type="checkbox"[^>]*disabled=""/)
  })
})

describe('the Chats section while the window shows a host (decision 1726, B2.1)', () => {
  const chat = (id: string, assistant: boolean) => summary({ id, title: `Chat ${id}`, projectPath: '/h/chat-cwd', assistant })
  it('keeps the Assistant chats of the host in the list', () => {
    hoisted.showsHost = true
    hoisted.summaries = [chat('a1', true), chat('c1', false)]
    const out = renderToStaticMarkup(createElement(ChatsSection))
    expect(out).toContain('Dozer') // an Assistant chat reads Dozer
    expect(out).toContain('Chat c1')
    expect(out).toContain('aria-label="2 open"')
  })

  it('on this Mac the Assistant chats are left out (they show under the operator Dozer)', () => {
    hoisted.showsHost = false
    hoisted.summaries = [chat('a1', true), chat('c1', false)]
    const out = renderToStaticMarkup(createElement(ChatsSection))
    expect(out).toContain('Chat c1')
    expect(out).toContain('aria-label="1 open"')
  })
})
