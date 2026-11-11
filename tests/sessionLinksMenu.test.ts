import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { COPIED_MS, CopyLinkItem, createCopyLinkController, type CopyLinkState } from '../src/renderer/src/sessionLinks/CopyLinkItem'
import { menuAt, isMenuCloseKey } from '../src/renderer/src/sessionLinks/rowMenu'
import { SessionRowMenuView } from '../src/renderer/src/sessionLinks/SessionRowMenu'
import { sessionLinkTarget } from '../src/renderer/src/sessionLinks/openSessionLink'

const ID = '0a1b2c3d-0000-4000-8000-000000000001'
const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('Copy link controller (CopyLinkItem logic, no DOM in the repo)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('a resolving write: Copied, write called once with the link, onDone after 800 ms', async () => {
    const write = vi.fn(async (_text: string) => undefined)
    const onDone = vi.fn()
    const states: CopyLinkState[] = []
    const controller = createCopyLinkController({ link: sessionLinkOf(ID), write, onState: (s) => states.push(s), onDone })
    await controller.copy()
    expect(COPIED_MS).toBe(800)
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledWith(`claunes://session/${ID}`)
    expect(states).toEqual(['copied'])
    expect(onDone).not.toHaveBeenCalled()
    vi.advanceTimersByTime(799)
    expect(onDone).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a rejecting write: Could not copy, onDone is never called', async () => {
    const onDone = vi.fn()
    const states: CopyLinkState[] = []
    const controller = createCopyLinkController({ link: sessionLinkOf(ID), write: async () => Promise.reject(new Error('denied')), onState: (s) => states.push(s), onDone })
    await controller.copy()
    vi.advanceTimersByTime(10_000)
    expect(states).toEqual(['failed'])
    expect(onDone).not.toHaveBeenCalled()
  })

  it('dispose cancels the pending close', async () => {
    const onDone = vi.fn()
    const controller = createCopyLinkController({ link: sessionLinkOf(ID), write: async () => undefined, onState: () => undefined, onDone })
    await controller.copy()
    controller.dispose()
    vi.advanceTimersByTime(5_000)
    expect(onDone).not.toHaveBeenCalled()
  })
})

describe('CopyLinkItem and the row menu markup', () => {
  it('the item reads Copy link to session at first', () => {
    const out = renderToStaticMarkup(createElement(CopyLinkItem, { sessionId: ID, onDone: () => undefined }))
    expect(out).toContain('role="menuitem"')
    expect(out).toContain('Copy link to session')
  })
  it('the menu view holds the item at the given point and is a menu', () => {
    const out = renderToStaticMarkup(createElement(SessionRowMenuView, { sessionId: ID, x: 12, y: 34, onClose: () => undefined }))
    expect(out).toContain('role="menu"')
    expect(out).toContain('Copy link to session')
    expect(out).toContain('left:12px')
    expect(out).toContain('top:34px')
  })
})

describe('Which rows get a menu (T20)', () => {
  const event = (): { preventDefault(): void; clientX: number; clientY: number; prevented: boolean } => {
    const e = { clientX: 5, clientY: 9, prevented: false, preventDefault() { e.prevented = true } }
    return e
  }
  it('a row with origin claunes opens the menu at the cursor on contextmenu', () => {
    const e = event()
    expect(menuAt(e, { id: ID, origin: 'claunes' })).toEqual({ sessionId: ID, x: 5, y: 9 })
    expect(e.prevented).toBe(true)
  })
  it('a row with origin import opens none and leaves the event alone', () => {
    const e = event()
    expect(menuAt(e, { id: ID, origin: 'import' })).toBeNull()
    expect(e.prevented).toBe(false)
  })
  it('Escape closes the menu, other keys do not', () => {
    expect(isMenuCloseKey('Escape')).toBe(true)
    expect(isMenuCloseKey('Enter')).toBe(false)
  })
  it('the live and Done rows of Spaces and Chats open it; the tab menu lists the item', () => {
    const spaces = src('spaces/SpacesSection.tsx')
    const chats = src('chats/ChatsSection.tsx')
    const tabs = src('workspace/TabStrip.tsx')
    // Slice 62b: the live rows moved into NestedRows, which gets the menu opener as a prop; the Done rows stay here.
    expect(spaces.split('onContextMenu={(e) => rowMenu.open(e, s)}').length - 1).toBe(1)
    expect(spaces).toContain('onContextMenu={rowMenu.open}')
    expect(src('nested/NestedRows.tsx')).toContain('onContextMenu={(e) => onContextMenu(e, s)}')
    expect(chats.split('onContextMenu={(e) => rowMenu.open(e, s)}').length - 1).toBe(2)
    expect(tabs).toContain('<CopyLinkItem sessionId={s.id}')
    expect(tabs.indexOf('Mark done')).toBeLessThan(tabs.indexOf('<CopyLinkItem'))
  })
  it('the menu is a portal, never inside the row button', () => {
    expect(src('sessionLinks/SessionRowMenu.tsx')).toContain('createPortal(')
    expect(src('sessionLinks/SessionRowMenu.tsx')).toContain('document.body')
  })
})

describe('Opening a link (B26)', () => {
  const list = [
    { id: 'a', status: 'idle' },
    { id: 'b', status: 'done' }
  ] as const
  it('a live session selects the session route, a done one the history route, an unknown id nothing', () => {
    expect(sessionLinkTarget(list, 'a')).toEqual({ kind: 'session', sessionId: 'a' })
    expect(sessionLinkTarget(list, 'b')).toEqual({ kind: 'history', sessionId: 'b' })
    expect(sessionLinkTarget(list, 'zzz')).toBeNull()
  })
  it('App.tsx mounts the provider once', () => {
    expect(src('App.tsx').split('<SessionLinkProvider>').length - 1).toBe(1)
  })
})
