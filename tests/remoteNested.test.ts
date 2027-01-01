import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator, SessionSummary } from '../src/shared/contracts'
import type { RemoteOpenGroup } from '../src/shared/remote'

/** Slice 259: nested sessions of another Mac stand under their parent, in a space, in the Remote section and under a remote operator. */

const state = vi.hoisted(() => ({ spaces: [] as unknown[], groups: [] as unknown[] }))

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined } }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: [], accounts: [], spaces: state.spaces }) }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({
  useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined, state: { route: { kind: 'chat' } }, select: () => undefined })
}))
vi.mock('../src/renderer/src/remote/useRemoteOpen', () => ({
  useRemoteOpen: () => ({ groups: state.groups, open: () => undefined, retry: () => undefined, selected: null })
}))
vi.mock('../src/renderer/src/remote/useRemote', () => ({
  useRemote: () => ({ status: { supported: true, state: 'detached', showsHost: false, hostId: null, name: null, error: null, detail: null, localWaiting: 0 }, hosts: [], loaded: true })
}))

import { nestRowsByFirst } from '../src/renderer/src/nested/tree'
import { NestedRows } from '../src/renderer/src/nested/NestedRows'
import { RemoteOperatorRows, type RemoteOperatorRowsProps } from '../src/renderer/src/operators/remote/RemoteOperatorRows'
import type { RemoteOperatorEntry } from '../src/renderer/src/operators/remote/model'
import { RemoteSection } from '../src/renderer/src/remote/RemoteSection'
import { mixRows, type MixedRow, type RemoteRow } from '../src/renderer/src/remote/spaceMatch'
import { summary } from './overviewHelpers'

const at = (time: string): string => `2026-12-01T${time}:00.000Z`
const ses = (id: string, time: string, parent: string | null = null, over: Partial<SessionSummary> = {}): SessionSummary =>
  summary({ id, title: `Talk ${id}`, startedAt: at(time), endedAt: null, parentSessionId: parent, ...over })

const P = ses('P', '10:00')
const C = ses('C', '10:05', 'P')
const on = (hostId: string, session: SessionSummary): RemoteRow => ({ hostId, hostName: 'Test-Mini', session })
const ids = (rows: readonly MixedRow[]): string[] => rows.map((m) => (m.kind === 'remote' ? m.row.session.id : m.session.id))
const depths = (rows: readonly { depth: number }[]): number[] => rows.map((r) => r.depth)
const count = (out: string, text: string): number => out.split(text).length - 1
const css = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8')

describe('slice 259 (B2): mixRows nests remote rows per host', () => {
  it('T1: a child follows its parent at depth 1', () => {
    const out = mixRows([], [on('h1', C), on('h1', P)])
    expect(ids(out)).toEqual(['P', 'C'])
    expect(depths(out)).toEqual([0, 1])
  })

  it('T2: a parent is only found on the same host', () => {
    expect(depths(mixRows([], [on('h2', C), on('h1', P)]))).toEqual([0, 0])
  })

  it("T3: a remote unit counts with its parent's activity", () => {
    const local = { session: ses('L', '10:30'), depth: 0 }
    const out = mixRows([local], [on('h1', P), on('h1', ses('C', '11:00', 'P'))])
    expect(ids(out)).toEqual(['L', 'P', 'C'])
  })

  it('T4: a child without its parent in the list is a normal row', () => {
    expect(depths(mixRows([], [on('h1', C)]))).toEqual([0])
  })

  it('T5: children stand in start order', () => {
    expect(ids(mixRows([], [on('h1', ses('C2', '10:10', 'P')), on('h1', C), on('h1', P)]))).toEqual(['P', 'C', 'C2'])
  })
})

describe('slice 259 (B1): nestRowsByFirst', () => {
  it('T6: a unit stands where its first member stood', () => {
    const out = nestRowsByFirst([C, ses('X', '09:00'), P])
    expect(out.map((r) => r.session.id)).toEqual(['P', 'C', 'X'])
    expect(depths(out)).toEqual([0, 1, 0])
  })

  it('T7: without parents the order of the list stays', () => {
    const out = nestRowsByFirst([ses('X', '10:10'), ses('Y', '10:00')])
    expect(out.map((r) => r.session.id)).toEqual(['X', 'Y'])
    expect(depths(out)).toEqual([0, 0])
    expect(nestRowsByFirst([])).toEqual([])
  })
})

describe('slice 259 (B5): the look of a child row', () => {
  it('T8: in a space', () => {
    const out = renderToStaticMarkup(
      createElement(NestedRows, {
        active: [],
        activeId: null,
        onSelectSession: () => undefined,
        onSelectHistory: () => undefined,
        onContextMenu: () => undefined,
        remote: [on('h1', C), on('h1', P)],
        selectedRemote: { hostId: 'h1', sessionId: 'C' },
        onSelectRemote: () => undefined
      })
    )
    const marker = 'class="sp-session remote child selected"'
    expect(out).toContain(marker)
    const row = out.slice(out.indexOf(marker))
    expect(row.indexOf('sp-child-mark')).toBeGreaterThan(-1)
    expect(row.indexOf('sp-child-mark')).toBeLessThan(row.indexOf('tr-badge'))
    expect(count(out, 'class="sp-host"')).toBe(2)
    expect(count(out, 'sp-child-mark')).toBe(1)
  })

  it('T9: in the Remote section', () => {
    const group: RemoteOpenGroup = { hostId: 'h1', name: 'Test-Mini', state: 'open', sessions: [C, P], more: 0 }
    state.groups = [group]
    const out = renderToStaticMarkup(createElement(RemoteSection))
    expect(out.indexOf('Talk P')).toBeGreaterThan(-1)
    expect(out.indexOf('Talk P')).toBeLessThan(out.indexOf('Talk C'))
    expect(count(out, 'class="sp-session child"')).toBe(1)
    expect(count(out, 'sp-child-mark')).toBe(1)
  })

  it('T10: under a remote operator', () => {
    const noop = (): void => undefined
    const operator: Operator = {
      id: 'o1',
      name: 'Test-Mini-Op',
      icon: null,
      color: null,
      profileId: 'p9',
      homePath: '/mini/op',
      homeKind: 'dozer',
      instructions: '',
      showFiles: false,
      createdAt: at('08:00'),
      removedAt: null
    }
    const entry: RemoteOperatorEntry = { hostId: 'h1', hostName: 'Test-Mini', state: 'open', operator, live: [C, P] }
    const props: RemoteOperatorRowsProps = { entries: [entry], activeRemote: null, folded: new Set(), pending: new Set(), errors: new Map(), onToggleFold: noop, onOpenSession: noop, onNewConversation: noop, onAttach: noop }
    const out = renderToStaticMarkup(createElement(RemoteOperatorRows, props))
    expect(out.indexOf('Talk P')).toBeGreaterThan(-1)
    expect(out.indexOf('Talk P')).toBeLessThan(out.indexOf('Talk C'))
    expect(count(out, 'class="sp-session child"')).toBe(1)
    expect(count(out, 'sp-child-mark')).toBe(1)
  })

  it('T11: the indent rules', () => {
    expect(css('remote/remote.css')).toMatch(/\.remote-folder \.sp-session\.child\s*\{\s*padding-left: 38px;/)
    expect(css('operators/operators.css')).toMatch(/\.operators-section \.sp-session\.child\s*\{\s*padding-left: 42px;/)
  })
})
