import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '../src/shared/contracts'
// `lib/api` reads `window` when imported; the markup is static, so no event is ever delivered.
const restart = vi.hoisted(() => {
  const state = { impl: async (): Promise<void> => undefined, calls: 0 }
  return Object.assign(() => { state.calls += 1; return state.impl() }, { state })
})
vi.mock('../src/renderer/src/lib/api', () => ({ api: { updates: { restart, status: vi.fn(), check: vi.fn() }, settings: { get: vi.fn(), update: vi.fn() }, on: () => () => undefined } }))

import { UpdateLineView, restartUpdate, updateLineProps } from '../src/renderer/src/updates/UpdateLine'
import { UpdatesCardView } from '../src/renderer/src/updates/UpdatesCard'

const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const noop = (): void => undefined
/** The first `<button>` element in a rendered tree whose text is `label` (the repo has no DOM to click in). */
function findButton(node: ReactNode, label: string): ReactElement<{ onClick(): void }> {
  const hits: ReactElement<{ onClick(): void }>[] = []
  const walk = (n: ReactNode): void => {
    if (!isValidElement(n)) return
    const el = n as ReactElement<{ children?: ReactNode; onClick?(): void }>
    if (el.type === 'button' && Children.toArray(el.props.children).join('') === label) hits.push(el as ReactElement<{ onClick(): void }>)
    Children.forEach(el.props.children, walk)
  }
  walk(node)
  if (hits.length !== 1) throw new Error(`expected one ${label} button, found ${hits.length}`)
  return hits[0] as ReactElement<{ onClick(): void }>
}
const cur = '0.7.2'
const card = (status: UpdateStatus, over: Partial<Parameters<typeof UpdatesCardView>[0]> = {}): string =>
  renderToStaticMarkup(createElement(UpdatesCardView, { status, autoUpdate: true, line: null, onToggle: noop, onCheck: noop, onRestart: noop, error: null, ...over }))

describe('UpdateLine (slice 50 B16)', () => {
  beforeEach(() => { restart.state.calls = 0 })
  it('ready: the text and a Restart now button', () => {
    const out = renderToStaticMarkup(createElement(UpdateLineView, { status: { kind: 'ready', current: cur, version: '9.9.9' }, error: null, onRestart: noop, onSettings: noop }))
    expect(out).toContain('Update 9.9.9 ready')
    expect(out).toMatch(/<button[^>]*>Restart now<\/button>/)
  })
  it('unverified: one button that opens Settings', () => {
    const out = renderToStaticMarkup(createElement(UpdateLineView, { status: { kind: 'unverified', current: cur, version: '9.9.9', check: 'team' }, error: null, onRestart: noop, onSettings: noop }))
    expect(out).toMatch(/<button[^>]*>Update 9.9.9 could not be verified<\/button>/)
    expect(out).not.toContain('Restart now')
  })
  it('install-failed: one button with the unverified class that opens Settings (slice 193 B6)', () => {
    const select = vi.fn()
    const out = renderToStaticMarkup(createElement(UpdateLineView, { status: { kind: 'install-failed', current: '0.9.8', version: '0.9.9', step: 'rename' }, error: null, onRestart: noop, onSettings: noop }))
    expect(out).toMatch(/<button class="footer-row update-unverified"[^>]*>Update 0.9.9 failed<\/button>/)
    expect(out).not.toContain('Restart now')
    const props = updateLineProps({ kind: 'install-failed', current: '0.9.8', version: '0.9.9', step: 'rename' }, null, noop, select)
    findButton(UpdateLineView(props) as ReactElement<{ children: ReactNode }>, 'Update 0.9.9 failed').props.onClick()
    expect(select).toHaveBeenCalledTimes(1)
  })
  it('any other status renders nothing', () => {
    expect(renderToStaticMarkup(createElement(UpdateLineView, { status: { kind: 'downloading', current: cur, version: '9.9.9' }, error: null, onRestart: noop, onSettings: noop }))).toBe('')
    expect(renderToStaticMarkup(createElement(UpdateLineView, { status: null, error: null, onRestart: noop, onSettings: noop }))).toBe('')
  })
  it('the click handler calls updates.restart once', async () => {
    restart.state.impl = async () => undefined
    expect(await restartUpdate()).toBeNull()
    expect(restart.state.calls).toBe(1)
  })
  it('the Restart now button that UpdateLine builds calls updates.restart once and reports the outcome', async () => {
    restart.state.impl = async () => {
      throw new Error("Error invoking remote method 'updates:restart': Error: No update is ready.")
    }
    const errors: (string | null)[] = []
    const props = updateLineProps({ kind: 'ready', current: cur, version: '9.9.9' }, null, (e) => errors.push(e), noop)
    const tree = UpdateLineView(props) as ReactElement<{ children: ReactNode }>
    const button = findButton(tree, 'Restart now')
    button.props.onClick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(restart.state.calls).toBe(1)
    expect(errors).toEqual([null, 'No update is ready.'])
  })
  it('the unverified button that UpdateLine builds opens Settings', () => {
    const select = vi.fn()
    const props = updateLineProps({ kind: 'unverified', current: cur, version: '9.9.9', check: 'team' }, null, noop, select)
    const tree = UpdateLineView(props) as ReactElement<{ children: ReactNode }>
    findButton(tree, 'Update 9.9.9 could not be verified').props.onClick()
    expect(select).toHaveBeenCalledTimes(1)
  })
  it('a rejected restart gives the message without the IPC prefix', async () => {
    restart.state.impl = async () => {
      throw new Error("Error invoking remote method 'updates:restart': Error: No update is ready.")
    }
    expect(await restartUpdate()).toBe('No update is ready.')
  })
  it('Sidebar.tsx renders UpdateLine before the Settings button', () => {
    const sidebar = src('shell/Sidebar.tsx')
    expect(sidebar).toContain("import { UpdateLine } from '../updates/UpdateLine'")
    expect(sidebar.split('<UpdateLine />').length - 1).toBe(1)
    expect(sidebar.indexOf('<UpdateLine />')).toBeGreaterThan(sidebar.indexOf('className="sidebar-footer"'))
    expect(sidebar.indexOf('<UpdateLine />')).toBeLessThan(sidebar.indexOf("select({ kind: 'settings' })"))
  })
  it('SettingsScreen.tsx renders UpdatesCard after the Keep Mac awake card', () => {
    const settings = src('shell/SettingsScreen.tsx')
    expect(settings).toContain("import { UpdatesCard } from '../updates/UpdatesCard'")
    expect(settings.split('<UpdatesCard />').length - 1).toBe(1)
    expect(settings.indexOf('<UpdatesCard />')).toBeGreaterThan(settings.indexOf('<KeepAwakeCard />'))
  })
})

describe('UpdatesCard (slice 50 B17)', () => {
  it('unsupported: the line, no checkbox, no Check now', () => {
    const out = card({ kind: 'unsupported' }, { line: 'Updates only for the copy in /Applications.' })
    expect(out).toContain('aria-label="Updates"')
    expect(out).toContain('Updates only for the copy in /Applications.')
    expect(out).not.toContain('type="checkbox"')
    expect(out).not.toContain('Check now')
  })
  it('idle: version, checkbox, Check now, line', () => {
    const out = card({ kind: 'idle', current: cur, checkedAt: '2026-11-07T13:32:00Z' }, { line: 'Up to date · checked 14:32' })
    expect(out).toContain('Version 0.7.2')
    expect(out).toContain('Check for updates automatically')
    expect(out).toMatch(/<input[^>]*type="checkbox"[^>]*checked=""/)
    expect(out).toMatch(/<button(?![^>]*disabled)[^>]*>Check now<\/button>/)
    expect(out).toContain('Up to date · checked 14:32')
  })
  it('the checkbox follows autoUpdate', () => {
    expect(card({ kind: 'off', current: cur }, { autoUpdate: false })).not.toMatch(/checked=""/)
  })
  it('checking: Check now reads Checking… and is disabled', () => {
    const out = card({ kind: 'checking', current: cur })
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Checking…<\/button>/)
    expect(out).not.toContain('Check now')
  })
  it('downloading: the button is disabled too', () => {
    expect(card({ kind: 'downloading', current: cur, version: '0.7.3' }, { line: 'Downloading 0.7.3…' })).toMatch(/<button[^>]*disabled=""[^>]*>Checking…<\/button>/)
  })
  it('ready: the line and a Restart now button', () => {
    const out = card({ kind: 'ready', current: cur, version: '9.9.9' }, { line: '9.9.9 is ready. It installs when you restart or quit.' })
    expect(out).toContain('9.9.9 is ready. It installs when you restart or quit.')
    expect(out).toMatch(/<button[^>]*>Restart now<\/button>/)
  })
  it('other kinds have no Restart now', () => {
    expect(card({ kind: 'failed', current: cur, reason: 'x', checkedAt: '2026-11-07T13:32:00Z' }, { line: 'Could not check: x' })).not.toContain('Restart now')
  })
  it('an error shows under the card', () => {
    expect(card({ kind: 'off', current: cur }, { error: 'Could not save the setting: boom' })).toContain('Could not save the setting: boom')
  })
})
