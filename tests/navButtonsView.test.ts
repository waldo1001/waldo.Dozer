import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionSummary, Space } from '../src/shared/contracts'

// Slice 158a, V1 to V8. The repo has no DOM library (see tests/browserTabView.test.ts): the history is driven through
// `createNavController`, the keys through `createNavKeyHandler` with a fake document, the buttons and the list through
// the element tree of the pure `NavButtonsView`, and the hold timer with fake timers.

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined, schedules: { list: async () => [] } } }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({}) }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({}) }))
vi.mock('../src/renderer/src/workspace/WorkspaceProvider', () => ({ useWorkspace: () => ({}) }))

import { createNavController, navApi } from '../src/renderer/src/navigation/useNavHistory'
import { createNavKeyHandler } from '../src/renderer/src/navigation/navKeys'
import { HOLD_MS, createButtonController } from '../src/renderer/src/navigation/HistoryMenu'
import { NavButtonsView, createNavUi } from '../src/renderer/src/navigation/NavButtons'
import { placeOf, type PlaceContext } from '../src/renderer/src/navigation/history'
import type { Route } from '../src/renderer/src/shell/store'

const ROOT = join(__dirname, '../src/renderer/src')
const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const space = (path: string, name: string): Space => ({ path, name, lastActivityAt: '', lastProfileId: null }) as unknown as Space
const tab = (id: string, projectPath: string): SessionSummary =>
  ({ id, profileId: 'p1', projectPath, title: `Test-${id}`, origin: 'claunes', status: 'idle', startedAt: '2026-12-10T10:00:00.000Z' }) as unknown as SessionSummary

interface Rig {
  selected: Route[]
  ctx: PlaceContext
  controller: ReturnType<typeof createNavController>
  nav: ReturnType<typeof navApi>
  /** The user goes to a route: the route changes, then the effect of the hook observes it. */
  visit(route: Route): void
}

function rig(over: Partial<PlaceContext> = {}): Rig {
  const ctx: PlaceContext = {
    summaries: [tab('s1', '/a'), tab('s2', '/a')],
    listLoaded: true,
    spaces: [space('/a', 'a'), space('/b', 'b'), space('/c', 'c')],
    spacesLoaded: true,
    chatFolder: '/chat-cwd',
    remoteGroups: null,
    profileById: () => undefined,
    accountById: () => undefined,
    schedules: [],
    schedulesLoaded: true,
    ...over
  }
  const selected: Route[] = []
  const r = {} as Rig
  r.selected = selected
  r.ctx = ctx
  r.visit = (route) => r.controller.observe(placeOf(route, r.ctx.summaries, []))
  r.controller = createNavController({
    select: (route) => {
      selected.push(route)
      r.visit(route) // the route change that follows a select
    },
    context: () => r.ctx
  })
  r.nav = navApi(r.controller)
  return r
}

const click = () => ({ preventDefault: vi.fn(), button: 0 })

/** Every element of a tree that satisfies `match`; function components without hooks are called. */
function find(node: ReactNode, match: (el: ReactElement) => boolean, found: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    node.forEach((n) => find(n, match, found))
    return found
  }
  if (!isValidElement(node)) return found
  const el = node as ReactElement<{ children?: ReactNode }>
  if (match(el)) found.push(el)
  if (typeof el.type === 'function') find((el.type as (p: unknown) => ReactNode)(el.props), match, found)
  else find(el.props.children, match, found)
  return found
}
const button = (tree: ReactNode, label: string): ReactElement<Record<string, (e: unknown) => void>> =>
  find(tree, (el) => (el.props as Record<string, unknown>)['aria-label'] === label)[0] as ReactElement<Record<string, (e: unknown) => void>>

function view(r: Rig, ui: ReturnType<typeof createNavUi>, windows = false): ReactElement {
  return NavButtonsView({ windows, nav: r.nav, ui, menu: ui.menu() === null ? [] : r.nav.menu(ui.menu()!) }) as ReactElement
}

describe('NavButtonsView (V1)', () => {
  it('V1 first render: both buttons disabled with the Mac titles; the Windows titles on Windows', () => {
    const r = rig()
    const ui = createNavUi(() => r.nav, () => undefined)
    const html = renderToStaticMarkup(view(r, ui))
    expect(html).toContain('class="nav-buttons"')
    expect(html).toMatch(/<button[^>]*aria-label="Back"[^>]*disabled=""/)
    expect(html).toMatch(/<button[^>]*aria-label="Forward"[^>]*disabled=""/)
    expect(html).toContain('title="Back (⌘[)"')
    expect(html).toContain('title="Forward (⌘])"')
    const win = renderToStaticMarkup(view(r, ui, true))
    expect(win).toContain('title="Back (Alt+Left)"')
    expect(win).toContain('title="Forward (Alt+Right)"')
  })
})

describe('the history through the controller (V2, V3, V8)', () => {
  it('V2 home, a, b: Back is enabled and goes to a; Forward is enabled after it', () => {
    const r = rig()
    r.visit({ kind: 'home' })
    r.visit({ kind: 'space', path: '/a' })
    r.visit({ kind: 'space', path: '/b' })
    expect(r.nav.canBack).toBe(true)
    expect(r.nav.canForward).toBe(false)
    const ui = createNavUi(() => r.nav, () => undefined)
    const tree = view(r, ui)
    button(tree, 'Back').props['onClick']?.(click())
    expect(r.selected).toEqual([{ kind: 'space', path: '/a' }])
    expect(r.nav.canForward).toBe(true)
    expect(renderToStaticMarkup(view(r, ui))).not.toMatch(/aria-label="Forward"[^>]*disabled/)
  })

  it('V3 a tab of the same space is no step', () => {
    const r = rig()
    r.visit({ kind: 'space', path: '/a' })
    r.visit({ kind: 'session', sessionId: 's2' })
    r.visit({ kind: 'session', sessionId: 's1' })
    expect(r.nav.canBack).toBe(false)
  })

  it('V8 a space removed between steps is skipped', () => {
    const r = rig()
    r.visit({ kind: 'space', path: '/a' })
    r.visit({ kind: 'space', path: '/b' })
    r.visit({ kind: 'space', path: '/c' })
    r.ctx = { ...r.ctx, spaces: r.ctx.spaces.filter((s) => s.path !== '/b') }
    r.nav.go('back')
    expect(r.selected).toEqual([{ kind: 'space', path: '/a' }])
  })

  it('a place that is not recorded (a session not in the list yet) does not move the history', () => {
    const r = rig()
    r.visit({ kind: 'space', path: '/a' })
    r.visit({ kind: 'session', sessionId: 'unknown' })
    expect(r.controller.history().entries).toHaveLength(1)
  })
})

describe('the keys (V4, V5)', () => {
  const keyEvent = (key: string, target: unknown = null) => ({ key, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, target: target as EventTarget | null, preventDefault: vi.fn() })
  const doc = (dialog: boolean) => ({ querySelector: () => (dialog ? {} : null) }) as unknown as Document
  function withHistory(): Rig {
    const r = rig()
    r.visit({ kind: 'space', path: '/a' })
    r.visit({ kind: 'space', path: '/b' })
    return r
  }

  it('V4 Cmd+[ goes back and is consumed; with a dialog open it does nothing and is not consumed', () => {
    const r = withHistory()
    const handler = createNavKeyHandler({ windows: false, nav: () => r.nav, doc: () => doc(false) })
    const e = keyEvent('[')
    handler(e)
    expect(r.selected).toEqual([{ kind: 'space', path: '/a' }])
    expect(e.preventDefault).toHaveBeenCalledTimes(1)

    const r2 = withHistory()
    const blocked = createNavKeyHandler({ windows: false, nav: () => r2.nav, doc: () => doc(true) })
    const e2 = keyEvent('[')
    blocked(e2)
    expect(r2.selected).toEqual([])
    expect(e2.preventDefault).not.toHaveBeenCalled()
  })

  it('with nothing to go to the key is still consumed and nothing happens', () => {
    const r = rig()
    const handler = createNavKeyHandler({ windows: false, nav: () => r.nav, doc: () => doc(false) })
    const e = keyEvent(']')
    handler(e)
    expect(r.selected).toEqual([])
    expect(e.preventDefault).toHaveBeenCalledTimes(1)
  })

  it('V5 Cmd+Left in a textarea does nothing and is not consumed', () => {
    const r = withHistory()
    const handler = createNavKeyHandler({ windows: false, nav: () => r.nav, doc: () => doc(false) })
    const e = keyEvent('ArrowLeft', { tagName: 'TEXTAREA' })
    handler(e)
    expect(r.selected).toEqual([])
    expect(e.preventDefault).not.toHaveBeenCalled()
    handler(keyEvent('ArrowLeft', { tagName: 'DIV' }))
    expect(r.selected).toEqual([{ kind: 'space', path: '/a' }])
  })
})

describe('the history list (V6, V7)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('V6 right-click opens a role=menu with b then a; a click on a goes there and the menu is gone', () => {
    const r = rig()
    r.visit({ kind: 'space', path: '/a' })
    r.visit({ kind: 'space', path: '/b' })
    r.visit({ kind: 'space', path: '/c' })
    const ui = createNavUi(() => r.nav, () => undefined)
    const ctxMenu = click()
    button(view(r, ui), 'Back').props['onContextMenu']?.(ctxMenu)
    expect(ctxMenu.preventDefault).toHaveBeenCalled()
    const tree = view(r, ui)
    const html = renderToStaticMarkup(tree)
    expect(html).toContain('role="menu"')
    const rows = [...html.matchAll(/role="menuitem"[^>]*>([^<]*)</g)].map((m) => m[1])
    expect(rows).toEqual(['b', 'a'])
    const row = find(tree, (el) => (el.props as Record<string, unknown>)['role'] === 'menuitem')[1] as ReactElement<Record<string, (e: unknown) => void>>
    row.props['onClick']?.(click())
    expect(r.selected).toEqual([{ kind: 'space', path: '/a' }])
    expect(renderToStaticMarkup(view(r, ui))).not.toContain('role="menu"')
  })

  it('a disabled button opens no list', () => {
    const r = rig()
    const ui = createNavUi(() => r.nav, () => undefined)
    button(view(r, ui), 'Back').props['onContextMenu']?.(click())
    expect(ui.menu()).toBeNull()
  })

  it('V7 a 500 ms hold opens the list and swallows the click; a short press is a click', () => {
    expect(HOLD_MS).toBe(500)
    const onOpen = vi.fn()
    const onStep = vi.fn()
    const c = createButtonController({ enabled: () => true, onOpen, onStep })
    c.onPointerDown({ button: 0 })
    vi.advanceTimersByTime(499)
    expect(onOpen).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onOpen).toHaveBeenCalledTimes(1)
    c.onPointerUp()
    const swallowed = click()
    c.onClick(swallowed)
    expect(onStep).not.toHaveBeenCalled()

    c.onPointerDown({ button: 0 })
    vi.advanceTimersByTime(300)
    c.onPointerUp()
    vi.advanceTimersByTime(1000)
    expect(onOpen).toHaveBeenCalledTimes(1)
    c.onClick(click())
    expect(onStep).toHaveBeenCalledTimes(1)
  })

  it('a release after 500 ms counts as a hold even when the timer has not run yet', () => {
    const onOpen = vi.fn()
    const onStep = vi.fn()
    const c = createButtonController({ enabled: () => true, onOpen, onStep })
    c.onPointerDown({ button: 0 })
    vi.setSystemTime(Date.now() + 700) // the clock moved on, no timer task ran (a busy window)
    c.onPointerUp()
    c.onClick({ preventDefault: () => undefined })
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onStep).not.toHaveBeenCalled()
  })

  it('leaving the button cancels the hold; a secondary button starts none; a disabled button starts none', () => {
    const onOpen = vi.fn()
    let enabled = true
    const c = createButtonController({ enabled: () => enabled, onOpen, onStep: () => undefined })
    c.onPointerDown({ button: 0 })
    vi.advanceTimersByTime(200)
    c.onPointerLeave()
    vi.advanceTimersByTime(1000)
    c.onPointerDown({ button: 2 })
    vi.advanceTimersByTime(1000)
    enabled = false
    c.onPointerDown({ button: 0 })
    vi.advanceTimersByTime(1000)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('the hold opens the list through the ui too', () => {
    const r = rig()
    r.visit({ kind: 'space', path: '/a' })
    r.visit({ kind: 'space', path: '/b' })
    const ui = createNavUi(() => r.nav, () => undefined)
    const btn = button(view(r, ui), 'Back')
    btn.props['onPointerDown']?.({ button: 0 })
    vi.advanceTimersByTime(500)
    expect(ui.menu()).toBe('back')
    ui.close()
    expect(ui.menu()).toBeNull()
  })
})

describe('wiring (source)', () => {
  it('Layout renders the nav prop inside the detail column strip; App passes NavButtons', () => {
    const layout = strip(readFileSync(join(ROOT, 'shell/Layout.tsx'), 'utf8'))
    expect(layout).toContain('nav?: React.ReactNode')
    expect(layout).toMatch(/<section className="detail">\s*<div className="drag-strip detail-strip">[\s\S]*?className="nav-btn sidebar-toggle"[\s\S]*?<\/button>\s*\{nav\}\s*<\/div>/)
    const app = strip(readFileSync(join(ROOT, 'App.tsx'), 'utf8'))
    expect(app).toContain('nav={<NavButtons />}')
    expect(app).toContain("from './navigation/NavButtons'")
  })

  it('the buttons do not drag the window', () => {
    const css = readFileSync(join(ROOT, 'navigation/nav.css'), 'utf8')
    expect(css).toContain('-webkit-app-region: no-drag')
  })
})

describe('createElement is available for the view', () => {
  it('NavButtonsView is a pure function component', () => {
    expect(typeof createElement).toBe('function')
    expect(typeof NavButtonsView).toBe('function')
  })
})
