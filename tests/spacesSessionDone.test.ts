import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { NestedRows } from '../src/renderer/src/nested/NestedRows'
import { createDoneRunner } from '../src/renderer/src/schedules/doneChecks'
import { doneStatusMap, sessionDoneNote } from '../src/renderer/src/spaces/sessionDone'
import type { SessionStatus, SessionSummary } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

/** Slice 164: the Done check mark on the session rows of a space. */

type Btn = ReactElement<{ className?: string; title?: string; disabled?: boolean; onClick?: () => void }>

function buttons(node: ReactNode, out: Btn[] = []): Btn[] {
  if (Array.isArray(node)) node.forEach((n) => buttons(n, out))
  else if (isValidElement(node)) {
    const el = node as ReactElement<{ children?: ReactNode }>
    if (el.type === 'button') out.push(el as Btn)
    buttons(el.props.children, out)
  }
  return out
}

function props(active: SessionSummary[], over: Partial<Parameters<typeof NestedRows>[0]> = {}): Parameters<typeof NestedRows>[0] {
  return { active, activeId: null, onSelectSession: () => undefined, onSelectHistory: () => undefined, onContextMenu: () => undefined, ...over }
}

const count = (html: string, needle: string): number => html.split(needle).length - 1
const checks = (p: Parameters<typeof NestedRows>[0]): Btn[] => buttons(NestedRows(p)).filter((b) => b.props.className === 'sp-done-btn')
const WORKING = 'Only a session that is not working can be marked done'

describe('slice 164: Done check marks on Spaces session rows', () => {
  const a = summary({ id: 'A', title: 'Alpha', status: 'idle', startedAt: '2026-12-01T10:00:00.000Z' })
  const b = summary({ id: 'B', title: 'Beta', status: 'working', startedAt: '2026-12-01T09:00:00.000Z' })
  const c = summary({ id: 'C', title: 'Gamma child', status: 'idle', parentSessionId: 'A' })

  it('V1 every local row gets a check and a wrapper, a remote row gets none', () => {
    const remote = { hostId: 'h1', hostName: 'MacMini1', session: summary({ id: 'r1', title: 'Remote chat', startedAt: '2026-12-01T08:00:00.000Z' }) }
    const html = renderToStaticMarkup(createElement(NestedRows, props([a, b, c], { onMarkDone: () => undefined, remote: [remote], selectedRemote: null, onSelectRemote: () => undefined })))
    expect(count(html, 'class="sp-done-btn"')).toBe(3)
    expect(count(html, 'sp-session-row')).toBe(3)
    expect(html).toContain('class="sp-session remote"')
  })

  it('V2 a Done parent has no check and no wrapper, its child has one', () => {
    const p = summary({ id: 'P', title: 'Parent', status: 'done' })
    const child = summary({ id: 'C', title: 'Child', status: 'idle', parentSessionId: 'P' })
    const html = renderToStaticMarkup(createElement(NestedRows, props([p, child], { onMarkDone: () => undefined })))
    expect(count(html, 'class="sp-done-btn"')).toBe(1)
    expect(count(html, 'sp-session-row')).toBe(1)
    expect(html).toMatch(/<button class="sp-session done-parent"/)
  })

  it('V3 an idle check says Mark done, a working or waiting one is disabled with the reason', () => {
    const w = summary({ id: 'W', title: 'Waiting', status: 'waiting', startedAt: '2026-12-01T07:00:00.000Z' })
    // nest order: A, its child C, then B and W by start time
    const [ca, cc, cb, cw] = checks(props([a, b, c, w], { onMarkDone: () => undefined }))
    expect(ca?.props.title).toBe('Mark done')
    expect(ca?.props.disabled).toBe(false)
    expect(cb?.props.title).toBe(WORKING)
    expect(cb?.props.disabled).toBe(true)
    expect(cc?.props.disabled).toBe(false)
    expect(cw?.props.title).toBe(WORKING)
    expect(cw?.props.disabled).toBe(true)
  })

  it('V4 a busy session has its check disabled with Marking done, the others do not', () => {
    const [ca, cc] = checks(props([a, b, c], { onMarkDone: () => undefined, busyIds: new Set(['A']) }))
    expect(ca?.props.title).toBe('Marking done…')
    expect(ca?.props.disabled).toBe(true)
    expect(cc?.props.title).toBe('Mark done')
    expect(cc?.props.disabled).toBe(false)
  })

  it('V5 clicking a check marks that session and selects nothing', () => {
    const onMarkDone = vi.fn()
    const onSelectSession = vi.fn()
    const [ca] = checks(props([a, b, c], { onMarkDone, onSelectSession }))
    ca?.props.onClick?.()
    expect(onMarkDone).toHaveBeenCalledTimes(1)
    expect(onMarkDone).toHaveBeenCalledWith('A')
    expect(onSelectSession).not.toHaveBeenCalled()
  })

  it('V6 the selected row marks both the wrapper and the row button', () => {
    const html = renderToStaticMarkup(createElement(NestedRows, props([a, b], { activeId: 'A', onMarkDone: () => undefined })))
    expect(html).toContain('class="sp-session-row selected"')
    expect(html).toContain('class="sp-session selected"')
  })

  it('V7 without onMarkDone the markup is the old one', () => {
    const html = renderToStaticMarkup(createElement(NestedRows, props([a], { activeId: 'A' })))
    expect(html).not.toContain('sp-done-btn')
    expect(html).not.toContain('sp-session-row')
    expect(html.startsWith('<button class="sp-session selected"')).toBe(true)
  })

  it('V8 the failure note names one session and the error', () => {
    expect(sessionDoneNote({ failed: 1, error: 'busy' })).toBe('Could not mark 1 session done: busy')
    expect(sessionDoneNote({ failed: 1, error: null })).toBe('Could not mark 1 session done: unknown error')
    expect(sessionDoneNote({ failed: 0, error: null })).toBeNull()
  })

  it('V9 the check is hidden until hover, focus inside or the selected row', () => {
    const css = readFileSync(join(__dirname, '../src/renderer/src/nested/nested.css'), 'utf8')
    const rule = css.match(/\.sp-done-btn\s*\{[^}]*\}/)?.[0] ?? ''
    expect(rule).toContain('visibility: hidden')
    expect(css).toContain('.sp-session-row:hover .sp-done-btn')
    expect(css).toContain('.sp-session-row:focus-within .sp-done-btn')
    expect(css).toContain('.sp-session-row.selected .sp-done-btn')
  })

  it('V10 the live summaries win over the rows of the spaces list', () => {
    const map = doneStatusMap([{ id: 'A', status: 'idle' }, { id: 'B', status: 'working' }], [{ id: 'A', status: 'done' }, { id: 'X', status: 'idle' }])
    expect(map.get('A')).toBe('done')
    expect(map.get('B')).toBe('working')
    expect(map.get('X')).toBe('idle')
  })

  it('V11 a second click on a session that is Done by then is no failure (P5)', async () => {
    const stale: { id: string; status: SessionStatus }[] = [{ id: 'A', status: 'idle' }]
    let live: { id: string; status: SessionStatus }[] = [{ id: 'A', status: 'idle' }]
    const markDone = vi.fn(async () => {
      if (live[0]?.status === 'done') throw new Error('Session cannot handle "mark_done" while done')
      live = [{ id: 'A', status: 'done' }]
    })
    const runner = createDoneRunner({ markDone, isDone: (id) => doneStatusMap(stale, live).get(id) === 'done', onBusy: () => undefined, onResult: () => undefined })
    const first = await runner.run('A', ['A'])
    expect(first).toEqual({ failed: 0, error: null })
    const second = await runner.run('A', ['A'])
    expect(second).toEqual({ failed: 0, error: null })
    expect(markDone).toHaveBeenCalledTimes(1)
  })
})
