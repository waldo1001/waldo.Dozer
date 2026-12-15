import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Account } from '../src/shared/contracts'
import { ACCOUNT_COLOR, accountColor, accountIndex, STATE_COLOR } from '../src/renderer/src/brain/lenses/colors'
import { clock, duration, shortTokens } from '../src/renderer/src/brain/lenses/format'
import { foldGroup, groupOf, orderGroups } from '../src/renderer/src/brain/lenses/groups'
import { clampTooltip, LensTooltip } from '../src/renderer/src/brain/lenses/Tooltip'
import { READY as MAP_READY } from '../src/renderer/src/brain/lenses/map/ready'
import { READY as NEEDS_READY } from '../src/renderer/src/brain/lenses/needs/ready'
import { READY as QUOTA_READY } from '../src/renderer/src/brain/lenses/quota/ready'
import { READY as TIMELINE_READY } from '../src/renderer/src/brain/lenses/timeline/ready'
import { CANVAS_LENSES, initialLens, isTypingTarget, LENSES, lensForKey, readyLenses } from '../src/renderer/src/brain/lenses/lens'

const noMods = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }
const acc = (id: string, createdAt: string, over: Partial<Account> = {}): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null, ...over })

describe('lenses (slice 169b B1)', () => {
  it('six lenses in order with keys 1-6', () => {
    expect(LENSES.map((l) => [l.id, l.label, l.key])).toEqual([
      ['accounts', 'Accounts', '1'], ['spaces', 'Spaces', '2'], ['timeline', 'Timeline', '3'], ['needs', 'Needs me', '4'], ['quota', 'Quota', '5'], ['map', 'Map', '6']
    ])
    expect(CANVAS_LENSES).toEqual(['accounts', 'spaces'])
  })
  it('readyLenses() is accounts and spaces, then every lens whose ready.ts says true, in tab order', () => {
    const flags = { timeline: TIMELINE_READY, needs: NEEDS_READY, quota: QUOTA_READY, map: MAP_READY }
    expect(readyLenses()).toEqual(['accounts', 'spaces', ...(['timeline', 'needs', 'quota', 'map'] as const).filter((id) => flags[id])])
  })
  it('lensForKey (decision 1958): matches event.code Digit1-6 on any layout; Shift is fine; Cmd, Ctrl and Alt are not', () => {
    const ready = ['accounts', 'spaces'] as const
    const ev = (over: Partial<Parameters<typeof lensForKey>[0]>) => ({ code: 'Digit2', key: '2', ...noMods, ...over })
    expect(lensForKey(ev({}), ready)).toBe('spaces')
    expect(lensForKey(ev({ code: 'Digit1', key: '1' }), ready)).toBe('accounts')
    // AZERTY: the top-row digit types `é` without Shift and `2` with it.
    expect(lensForKey(ev({ key: 'é', shiftKey: false }), ready)).toBe('spaces')
    expect(lensForKey(ev({ key: '2', shiftKey: true }), ready)).toBe('spaces')
    expect(lensForKey(ev({ metaKey: true }), ready)).toBeNull()
    expect(lensForKey(ev({ ctrlKey: true }), ready)).toBeNull()
    expect(lensForKey(ev({ altKey: true }), ready)).toBeNull()
    expect(lensForKey(ev({ code: 'Numpad2', key: '2' }), ready)).toBeNull()
    expect(lensForKey(ev({ code: 'Digit3', key: '3' }), ready)).toBeNull()
    expect(lensForKey(ev({ code: 'KeyA', key: 'a' }), ready)).toBeNull()
    expect(lensForKey(ev({ code: 'Digit3', key: '3' }), ['accounts', 'spaces', 'timeline'])).toBe('timeline')
  })
  it('initialLens: a saved lens that is not ready falls back to accounts', () => {
    expect(initialLens('timeline', ['accounts', 'spaces'])).toBe('accounts')
    expect(initialLens('spaces', ['accounts', 'spaces'])).toBe('spaces')
    expect(initialLens(null, ['accounts', 'spaces'])).toBe('accounts')
  })
  it('isTypingTarget: textarea true, button false, a span inside [contenteditable] true, null false', () => {
    const el = (tag: string, editable = false, parent?: object) => ({ tagName: tag.toUpperCase(), closest: (sel: string) => (sel === '[contenteditable]' && (editable || parent) ? {} : null) }) as unknown as Element
    expect(isTypingTarget(el('textarea'))).toBe(true)
    expect(isTypingTarget(el('input'))).toBe(true)
    expect(isTypingTarget(el('select'))).toBe(true)
    expect(isTypingTarget(el('button'))).toBe(false)
    expect(isTypingTarget(el('span', false, {}))).toBe(true)
    expect(isTypingTarget(null)).toBe(false)
  })
})

describe('format (B6.2)', () => {
  it('duration: minutes under an hour, else h and two-digit minutes', () => {
    expect(duration(0)).toBe('0m')
    expect(duration(41 * 60e3)).toBe('41m')
    expect(duration(125 * 60e3)).toBe('2h 05m')
    expect(duration(60 * 60e3)).toBe('1h 00m')
    expect(duration(29_999)).toBe('0m')
    expect(duration(30_000)).toBe('1m')
  })
  it('shortTokens: whole thousands, <1k, n/a', () => {
    expect(shortTokens(412_300)).toBe('412k')
    expect(shortTokens(800)).toBe('<1k')
    expect(shortTokens(null)).toBe('n/a')
  })
  it('clock: local HH:MM zero-padded', () => {
    expect(clock(new Date(2026, 11, 14, 9, 5).getTime())).toBe('09:05')
    expect(clock(new Date(2026, 11, 14, 23, 59).getTime())).toBe('23:59')
  })
})

describe('colors (B5)', () => {
  it('accountIndex: live accounts by createdAt, the deleted one absent; accountColor picks the slot', () => {
    const list = [acc('a3', '2026-03-01T00:00:00.000Z'), acc('a1', '2026-01-01T00:00:00.000Z'), acc('gone', '2026-01-15T00:00:00.000Z', { deletedAt: '2026-02-01T00:00:00.000Z' }), acc('a2', '2026-02-01T00:00:00.000Z')]
    const index = accountIndex(list)
    expect([...index.entries()].sort()).toEqual([['a1', 0], ['a2', 1], ['a3', 2]])
    expect(index.has('gone')).toBe(false)
    expect(accountColor('a2', index, true)).toBe(ACCOUNT_COLOR[1]!.light)
    expect(accountColor('a2', index, false)).toBe(ACCOUNT_COLOR[1]!.dark)
    expect(accountColor('unknown', index, false)).toBe(ACCOUNT_COLOR[0]!.dark)
  })
  it('eight account colours and a colour for every state', () => {
    expect(ACCOUNT_COLOR).toHaveLength(8)
    expect(ACCOUNT_COLOR[0]).toEqual({ dark: '#5283E0', light: '#305EB7' })
    expect(Object.keys(STATE_COLOR).sort()).toEqual(['done', 'error', 'idle', 'interrupted', 'limit', 'unknown', 'waiting', 'working'])
    expect(STATE_COLOR.limit).toEqual(STATE_COLOR.waiting)
  })
  it('the ninth account wraps to slot 0', () => {
    const list = Array.from({ length: 9 }, (_, i) => acc(`a${i}`, `2026-01-0${i + 1}T00:00:00.000Z`))
    expect(accountIndex(list).get('a8')).toBe(0)
  })
})

describe('groups (B6.1)', () => {
  it('foldGroup: ids past the cap fold into other; chats and other stay', () => {
    expect(foldGroup('space:/x', new Set(['space:/y']))).toBe('other')
    expect(foldGroup('space:/y', new Set(['space:/y']))).toBe('space:/y')
    expect(foldGroup('chats', new Set())).toBe('chats')
    expect(foldGroup('other', new Set())).toBe('other')
  })
  it('groupOf: chat folder, space path, worktree of a space, else other', () => {
    const spaces = [{ path: '/r/a', name: 'a', worktreePaths: ['/r/a/.claude/worktrees/w'] }] as never
    expect(groupOf({ projectPath: '/chat' }, spaces, '/chat')).toBe('chats')
    expect(groupOf({ projectPath: '/r/a' }, spaces, '/chat')).toBe('space:/r/a')
    expect(groupOf({ projectPath: '/r/a/.claude/worktrees/w' }, spaces, '/chat')).toBe('space:/r/a')
    expect(groupOf({ projectPath: '/r/x' }, spaces, '/chat')).toBe('other')
  })
  it('orderGroups: other and chats last; a space past the cap of 8 makes other appear', () => {
    const spaces = Array.from({ length: 9 }, (_, i) => ({ path: `/r/s${i}`, name: `s${i}`, hidden: false })) as never
    const ids = new Set([...Array.from({ length: 9 }, (_, i) => `space:/r/s${i}`), 'chats'])
    const out = orderGroups(ids, spaces)
    expect(out.map((g) => g.id)).toEqual([...Array.from({ length: 8 }, (_, i) => `space:/r/s${i}`), 'other', 'chats'])
    expect(out[8]!.label).toBe('Other spaces')
    expect(out[9]!.label).toBe('Chats')
  })
})

describe('LensTooltip (B6.3, FIX 2)', () => {
  const bounds = { left: 100, top: 50, right: 700, bottom: 450 }
  it('clampTooltip keeps the box inside the bounds on every side', () => {
    const size = { width: 300, height: 80 }
    expect(clampTooltip(200, 100, size, bounds)).toEqual({ left: 200, top: 100 })
    expect(clampTooltip(650, 100, size, bounds)).toEqual({ left: 400, top: 100 })
    expect(clampTooltip(20, 100, size, bounds)).toEqual({ left: 100, top: 100 })
    expect(clampTooltip(200, 440, size, bounds)).toEqual({ left: 200, top: 370 })
    expect(clampTooltip(200, 0, size, bounds)).toEqual({ left: 200, top: 50 })
    expect(clampTooltip(0, 0, { width: 900, height: 900 }, bounds)).toEqual({ left: 100, top: 50 })
  })
  it('renders at the clamped position with the first line bold', () => {
    const out = renderToStaticMarkup(createElement(LensTooltip, { x: 690, y: 445, lines: ['Title', 'More'], bounds, size: { width: 300, height: 80 } }))
    expect(out).toContain('left:400px')
    expect(out).toContain('top:370px')
    expect(out).toMatch(/brain-lens-tip-head[^>]*>Title</)
    expect(out).toContain('>More<')
  })
})
