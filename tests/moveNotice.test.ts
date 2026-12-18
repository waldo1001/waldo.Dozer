import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appHandlers } from '../src/main/ipc/app'
import { dismissMoveNotice, readMoveNotice } from '../src/main/platform/moveNotice'

// Slice 190e (P9, decision 2145, rule 7): the one notice after the move. Slice 190c wrote `moved.json` with `noticeDismissed: false`.
// The wording below is the spec's: "Claunes Agents" is the old name on purpose, so this file is on the allow list of tests/oldName.test.ts.

const app = vi.hoisted(() => ({ moveNotice: vi.fn(), dismissMoveNotice: vi.fn() }))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { app, on: () => () => undefined } }))

import { MoveNoticeView, moveNoticeActions, moveNoticeText } from '../src/renderer/src/shell/MoveNoticeView'

describe('moved.json: shown once', () => {
  let home: string
  const marker = (): string => join(home, 'moved.json')
  beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-move-notice-')))
  })
  afterEach(() => rmSync(home, { recursive: true, force: true }))
  const write = (text: object | string): void => writeFileSync(marker(), typeof text === 'string' ? text : JSON.stringify(text))

  it('noticeDismissed false: show', () => {
    write({ from: '/x/.claunes', at: '2026-12-20T10:00:00.000Z', noticeDismissed: false })
    expect(readMoveNotice(home)).toEqual({ show: true })
  })

  it('no moved.json (a fresh install, or a start that never moved): no notice', () => {
    expect(readMoveNotice(home)).toEqual({ show: false })
  })

  it('noticeDismissed true: no notice', () => {
    write({ from: '/x/.claunes', at: '2026-12-20T10:00:00.000Z', noticeDismissed: true })
    expect(readMoveNotice(home)).toEqual({ show: false })
  })

  it('text that is not JSON, or has no boolean, gives no notice and no throw', () => {
    write('{not json')
    expect(readMoveNotice(home)).toEqual({ show: false })
    write({ from: '/x' })
    expect(readMoveNotice(home)).toEqual({ show: false })
  })

  it('dismiss writes true, keeps the rest of the file, and the next read says no', () => {
    write({ from: '/x/.claunes', at: '2026-12-20T10:00:00.000Z', noticeDismissed: false })
    dismissMoveNotice(home)
    expect(JSON.parse(readFileSync(marker(), 'utf8'))).toEqual({ from: '/x/.claunes', at: '2026-12-20T10:00:00.000Z', noticeDismissed: true })
    expect(readMoveNotice(home)).toEqual({ show: false })
  })

  it('dismiss with no moved.json creates nothing', () => {
    dismissMoveNotice(home)
    expect(existsSync(marker())).toBe(false)
  })

  it('dismiss with an unreadable moved.json leaves it as it is', () => {
    write('{not json')
    dismissMoveNotice(home)
    expect(readFileSync(marker(), 'utf8')).toBe('{not json')
  })

  it('the app group answers from main and dismisses in main', async () => {
    write({ from: '/x/.claunes', at: 'a', noticeDismissed: false })
    const handlers = appHandlers({ home: () => home })
    expect(await handlers.moveNotice()).toEqual({ show: true })
    await handlers.dismissMoveNotice()
    expect(await handlers.moveNotice()).toEqual({ show: false })
  })
})

describe('MoveNoticeView', () => {
  const noop = (): void => undefined
  const html = (show: boolean, windows = false, showsHost = false): string => renderToStaticMarkup(createElement(MoveNoticeView, { show, windows, showsHost, onDismiss: noop }))

  it('says what the spec says on a Mac, with the button Got it', () => {
    expect(moveNoticeText(false)).toBe('Claunes Agents is now Dozer. Your accounts, sessions and archive came along. Sign in again to websites in the built-in browser, and add Dozer to your Dock.')
    const out = html(true)
    expect(out).toContain('role="status"')
    expect(out).toContain('Claunes Agents is now Dozer.')
    expect(out).toContain('and add Dozer to your Dock.')
    expect(out).toContain('Got it')
  })

  it('on Windows the last part is a shortcut to Dozer.exe', () => {
    expect(moveNoticeText(true)).toBe('Claunes Agents is now Dozer. Your accounts, sessions and archive came along. Sign in again to websites in the built-in browser, and make a new shortcut to Dozer.exe.')
    expect(html(true, true)).toContain('make a new shortcut to Dozer.exe.')
  })

  it('nothing without the flag, and nothing while another Mac is shown', () => {
    expect(html(false)).toBe('')
    expect(html(true, false, true)).toBe('')
  })

  it('Got it calls onDismiss', () => {
    const onDismiss = vi.fn()
    const tree = MoveNoticeView({ show: true, windows: false, showsHost: false, onDismiss })
    const buttons: ReactElement[] = []
    const walk = (node: ReactNode): void => {
      if (Array.isArray(node)) node.forEach(walk)
      else if (isValidElement(node)) {
        if (node.type === 'button') buttons.push(node)
        walk((node.props as { children?: ReactNode }).children)
      }
    }
    walk(tree)
    expect(buttons).toHaveLength(1)
    ;(buttons[0]!.props as { onClick: () => void }).onClick()
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})

describe('moveNoticeActions', () => {
  beforeEach(() => vi.clearAllMocks())

  it('Got it asks main to write true, then hides the notice', async () => {
    const order: string[] = []
    app.dismissMoveNotice.mockImplementation(async () => {
      order.push('dismiss')
    })
    await moveNoticeActions({ hide: () => order.push('hide'), log: () => order.push('log') }).dismiss()
    expect(order).toEqual(['dismiss', 'hide'])
  })

  it('a failing call hides the notice for this run and logs', async () => {
    app.dismissMoveNotice.mockRejectedValue(new Error('boom'))
    const order: string[] = []
    await moveNoticeActions({ hide: () => order.push('hide'), log: () => order.push('log') }).dismiss()
    expect(order).toEqual(['log', 'hide'])
  })
})
