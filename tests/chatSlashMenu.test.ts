import { describe, expect, it } from 'vitest'
import { argHintLine, isMenuOpen, stillDismissed, wrapHighlight } from '../src/renderer/src/chat/slashMenuLogic'
import type { CommandRow } from '../src/shared/contracts'

const row = (name: string, argumentHint = ''): CommandRow => ({ name, description: '', argumentHint, builtin: false, aliases: [] })
const open = { armed: true, dismissed: false, blocked: false, focused: true, text: '/co' }

describe('isMenuOpen (slice 42, B10)', () => {
  it('T37 opens only with armed, not dismissed, not blocked, focused and a one-word slash text', () => {
    expect(isMenuOpen(open)).toBe(true)
    expect(isMenuOpen({ ...open, armed: false })).toBe(false)
    expect(isMenuOpen({ ...open, dismissed: true })).toBe(false)
    expect(isMenuOpen({ ...open, blocked: true })).toBe(false)
    expect(isMenuOpen({ ...open, focused: false })).toBe(false)
    expect(isMenuOpen({ ...open, text: '/co x' })).toBe(false)
    expect(isMenuOpen({ ...open, text: 'co' })).toBe(false)
    expect(isMenuOpen({ ...open, text: '/' })).toBe(true)
  })
})

describe('wrapHighlight (slice 42, B12)', () => {
  it('T38 wraps up at the top and down at the bottom, and stays at 0 with no rows', () => {
    expect(wrapHighlight(0, -1, 3)).toBe(2)
    expect(wrapHighlight(2, 1, 3)).toBe(0)
    expect(wrapHighlight(0, 1, 0)).toBe(0)
    expect(wrapHighlight(0, 1, 3)).toBe(1)
    expect(wrapHighlight(2, -1, 3)).toBe(1)
  })
})

describe('argHintLine (slice 42, B15)', () => {
  it('T39 the longest row name followed by a space gives the hint; no hint or no space gives null', () => {
    const rows = [row('a', '<f>'), row('a b', '<g>')]
    expect(argHintLine('/a b x', rows)).toBe('/a b <g>')
    expect(argHintLine('/a x', rows)).toBe('/a <f>')
    expect(argHintLine('/a ', [row('a')])).toBeNull()
    expect(argHintLine('/a', rows)).toBeNull()
    expect(argHintLine('plain', rows)).toBeNull()
  })

  it('T40 an MCP prompt name with a space matches by its full name', () => {
    expect(argHintLine('/fx:hello (MCP) w', [row('fx:hello (MCP)', '<who>')])).toBe('/fx:hello (MCP) <who>')
  })
})

describe('stillDismissed (slice 42, B10, FIX round 1)', () => {
  it('T47 Esc stays while the text starts with /, and ends when the text no longer does (a send, delete all, a restored draft)', () => {
    expect(stillDismissed(true, '/co')).toBe(true)
    expect(stillDismissed(true, '/co x')).toBe(true)
    expect(stillDismissed(true, '')).toBe(false)
    expect(stillDismissed(true, 'hello')).toBe(false)
    expect(stillDismissed(false, '/co')).toBe(false)
  })
})
