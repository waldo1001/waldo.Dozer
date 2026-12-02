import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Space } from '../src/shared/contracts'
import type { RemoteOpenGroup } from '../src/shared/remote'

/** Slice 134b: the rows in the Spaces section and the Remote section without what merged. */

const state = vi.hoisted(() => ({ spaces: [] as unknown[], showsHost: false, groups: [] as unknown[] }))

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined } }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: [], accounts: [], spaces: state.spaces }) }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({
  useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined, state: { route: { kind: 'chat' } }, select: () => undefined })
}))
vi.mock('../src/renderer/src/remote/useRemoteOpen', () => ({
  useRemoteOpen: () => ({ groups: state.groups, open: () => undefined, retry: () => undefined, selected: null })
}))
vi.mock('../src/renderer/src/remote/useRemote', () => ({
  useRemote: () => ({ status: { supported: true, state: state.showsHost ? 'attached' : 'detached', showsHost: state.showsHost, hostId: null, name: null, error: null, detail: null, localWaiting: 0 }, hosts: [], loaded: true })
}))

import { RemoteSection } from '../src/renderer/src/remote/RemoteSection'
import { NestedRows } from '../src/renderer/src/nested/NestedRows'
import { summary } from './overviewHelpers'

const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const space = (name: string): Space => ({ path: `/l/${name}`, name, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false })
const group = (sessions: ReturnType<typeof summary>[]): RemoteOpenGroup => ({ hostId: 'h1', name: 'MacMini1', state: 'open', sessions, more: 0 })

describe('slice 134b: remote rows in a space', () => {
  it('V1: a remote row is a sp-session remote button with the Mac name and no context menu', () => {
    const local = summary({ id: 'l1', title: 'Local chat' })
    const remote = { hostId: 'h1', hostName: 'MacMini1', session: summary({ id: 'r1', title: 'Remote chat', startedAt: '2026-12-01T10:00:00.000Z' }) }
    const out = renderToStaticMarkup(
      createElement(NestedRows, { active: [local], activeId: null, onSelectSession: () => undefined, onSelectHistory: () => undefined, onContextMenu: () => undefined, remote: [remote], selectedRemote: null, onSelectRemote: () => undefined })
    )
    expect(out).toContain('Local chat')
    expect(out).toContain('class="sp-session remote"')
    expect(out).toContain('<span class="sp-host" title="MacMini1">MacMini1</span>')
    expect(out).toContain('Remote chat')
    const rowSource = src('nested/NestedRows.tsx')
    const remoteBranch = rowSource.slice(rowSource.indexOf('function RemoteRowButton'), rowSource.indexOf('export function NestedRows'))
    expect(remoteBranch).toContain('sp-session remote')
    expect(remoteBranch).not.toContain('onContextMenu')
  })

  it('V1b: the selected remote row is highlighted', () => {
    const remote = { hostId: 'h1', hostName: 'MacMini1', session: summary({ id: 'r1' }) }
    const out = renderToStaticMarkup(
      createElement(NestedRows, { active: [], activeId: null, onSelectSession: () => undefined, onSelectHistory: () => undefined, onContextMenu: () => undefined, remote: [remote], selectedRemote: { hostId: 'h1', sessionId: 'r1' }, onSelectRemote: () => undefined })
    )
    expect(out).toContain('class="sp-session remote selected"')
  })

  it('V2: SpacesSection merges and opens through openRemoteRow, never a second useRemoteOpen', () => {
    const source = src('spaces/SpacesSection.tsx')
    expect(source).toContain('openRemoteRow(')
    expect(source).toContain('mergeRemote(')
    expect(source).not.toContain('useRemoteOpen(')
  })
})

describe('slice 134b: the Remote section keeps only what did not merge', () => {
  it('V3: a window showing This Mac: all chats merged, the section renders nothing', () => {
    state.spaces = [space('x')]
    state.showsHost = false
    state.groups = [group([summary({ id: 'r1', projectPath: '/r/x', title: 'Merged chat' })])]
    expect(renderToStaticMarkup(createElement(RemoteSection))).toBe('')
  })

  it('V4: attached to a host: no merging, the chat stays in the section', () => {
    state.spaces = [space('x')]
    state.showsHost = true
    state.groups = [group([summary({ id: 'r1', projectPath: '/r/x', title: 'Merged chat' })])]
    expect(renderToStaticMarkup(createElement(RemoteSection))).toContain('Merged chat')
  })

  it('V5: the Mac name of a space row is styled like the one of NEEDS ME', () => {
    expect(readFileSync(join(__dirname, '../src/renderer/src/remote/remote.css'), 'utf8')).toMatch(/\.sw-host,\s*\.sp-host\s*\{/)
  })
})
