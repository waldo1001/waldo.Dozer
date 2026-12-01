import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SessionSummary } from '../src/shared/contracts'
import type { RemoteOpenGroup } from '../src/shared/remote'

/** Slice 133: folders in the Remote section. Pure string work, no platform skip. */

const state = vi.hoisted(() => ({ collapsed: new Set<string>(), groups: [] as unknown[] }))

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined } }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: [], accounts: [] }) }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({
  useShell: () => ({ collapsedSections: state.collapsed, toggleSection: () => undefined, state: { route: { kind: 'chat' } }, select: () => undefined })
}))
vi.mock('../src/renderer/src/remote/useRemoteOpen', () => ({
  useRemoteOpen: () => ({ groups: state.groups, open: () => undefined, retry: () => undefined, selected: null })
}))

import { RemoteSection } from '../src/renderer/src/remote/RemoteSection'
import { folderGroups, folderKey } from '../src/renderer/src/remote/remoteFolders'
import { summary } from './overviewHelpers'

const s = (id: string, projectPath: string, title = id): SessionSummary => summary({ id, projectPath, title })
const group = (sessions: SessionSummary[], more = 0, st: RemoteOpenGroup['state'] = 'open'): RemoteOpenGroup => ({ hostId: 'h1', name: 'MacMini1', state: st, sessions, more })
const render = (): string => renderToStaticMarkup(createElement(RemoteSection))

describe('slice 133: folderKey', () => {
  it('T1: the path itself, trailing slash stripped, root stays', () => {
    expect(folderKey('/Users/w/src/App')).toBe('/Users/w/src/App')
    expect(folderKey('/Users/w/src/App/')).toBe('/Users/w/src/App')
    expect(folderKey('/')).toBe('/')
  })

  it('T2: a Claude worktree belongs to its repo', () => {
    expect(folderKey('/Users/w/src/Repo/.claude/worktrees/spec-133')).toBe('/Users/w/src/Repo')
  })
})

describe('slice 133: folderGroups', () => {
  it('T3: empty input gives no groups', () => {
    expect(folderGroups([])).toEqual([])
  })

  it('T4: one group per folder, rows keep their order', () => {
    const out = folderGroups([s('a', '/x/Home'), s('b', '/x/Wtf'), s('c', '/x/Home')])
    expect(out.map((f) => f.key)).toEqual(['/x/Home', '/x/Wtf'])
    expect(out.map((f) => f.label)).toEqual(['Home', 'Wtf'])
    expect(out.map((f) => f.sessions.map((x) => x.id))).toEqual([['a', 'c'], ['b']])
  })

  it('T5: folders follow the first row, not the alphabet', () => {
    expect(folderGroups([s('a', '/x/Wtf'), s('b', '/x/Home')])[0]!.key).toBe('/x/Wtf')
  })

  it('T6: a worktree chat stands under its repo', () => {
    const out = folderGroups([s('a', '/x/Repo'), s('b', '/x/Repo/.claude/worktrees/w1')])
    expect(out).toHaveLength(1)
    expect(out[0]!.key).toBe('/x/Repo')
    expect(out[0]!.sessions.map((x) => x.id)).toEqual(['a', 'b'])
  })

  it('T7: a name clash gets the parent folder', () => {
    const out = folderGroups([s('a', '/c/CustomerA/App'), s('b', '/c/CustomerB/App'), s('c', '/c/Home')])
    expect(out.map((f) => f.label)).toEqual(['CustomerA/App', 'CustomerB/App', 'Home'])
  })

  it('T8: a parent of / keeps the plain name', () => {
    expect(folderGroups([s('a', '/App'), s('b', '/x/App')]).map((f) => f.label)).toEqual(['App', 'x/App'])
  })

  it('T9: the input is not changed', () => {
    const input = [s('a', '/x/Wtf'), s('b', '/x/Home'), s('c', '/x/Wtf')]
    const copy = structuredClone(input)
    folderGroups(input)
    expect(input).toEqual(copy)
  })
})

describe('slice 133: RemoteSection folders', () => {
  it('T10: a header per folder before its rows, the host name once', () => {
    state.collapsed = new Set()
    state.groups = [group([s('a', '/x/Home', 'Alpha session'), s('b', '/x/Wtf', 'Beta session')])]
    const out = render()
    const h = out.indexOf('<div class="remote-folder-name" title="/x/Home">Home</div>')
    const w = out.indexOf('title="/x/Wtf">Wtf</div>')
    expect(h).toBeGreaterThan(-1)
    expect(h).toBeLessThan(out.indexOf('Alpha session'))
    expect(w).toBeGreaterThan(-1)
    expect(w).toBeLessThan(out.indexOf('Beta session'))
    expect(out.split('<div class="remote-group-name">MacMini1</div>').length - 1).toBe(1)
  })

  it('T11: one folder still gets its header', () => {
    state.collapsed = new Set()
    state.groups = [group([s('a', '/x/Home', 'Alpha session')])]
    expect(render()).toContain('class="remote-folder-name"')
  })

  it('T12: the more line comes after the last session', () => {
    state.collapsed = new Set()
    state.groups = [group([s('a', '/x/Home', 'Alpha session'), s('b', '/x/Wtf', 'Beta session')], 3)]
    const out = render()
    expect(out.indexOf('and 3 more on MacMini1')).toBeGreaterThan(out.indexOf('Beta session'))
  })

  it('T13: an unreachable group has no folder header', () => {
    state.collapsed = new Set()
    state.groups = [group([], 0, 'unreachable')]
    const out = render()
    expect(out).toContain('MacMini1 is not reachable.')
    expect(out).not.toContain('remote-folder-name')
  })

  it('T14: the CSS has the folder rules', () => {
    const css = readFileSync(new URL('../src/renderer/src/remote/remote.css', import.meta.url), 'utf8')
    expect(css).toContain('.remote-folder-name')
    expect(css).toContain('.remote-folder .sp-session')
  })
})
