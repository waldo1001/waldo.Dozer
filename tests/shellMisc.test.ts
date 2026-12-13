import { describe, expect, it } from 'vitest'
import { friendlyError } from '../src/renderer/src/shell/errors'
import { DETAIL_MIN, SIDEBAR_DEFAULT, SIDEBAR_MIN, clampSidebarWidth, parseSidebarHidden, parseSidebarWidth, sidebarMax } from '../src/renderer/src/shell/sidebarWidth'

describe('friendlyError', () => {
  it('strips the Electron IPC wrapper and the error class', () => {
    const wrapped = new Error("Error invoking remote method 'profiles:create': ProfileError: A profile called \"Test-A\" already exists.")
    expect(friendlyError(wrapped)).toBe('A profile called "Test-A" already exists.')
  })

  it('keeps plain messages and handles non-errors', () => {
    expect(friendlyError(new Error('Plain'))).toBe('Plain')
    expect(friendlyError('text')).toBe('text')
    expect(friendlyError(undefined)).toBe('Something went wrong.')
  })
})

describe('sidebar width', () => {
  it('clamps to 200 .. window minus 320 for the detail column', () => {
    expect(clampSidebarWidth(50)).toBe(SIDEBAR_MIN)
    expect(clampSidebarWidth(300.4)).toBe(300)
    expect(clampSidebarWidth(1400)).toBe(1400)
    expect(clampSidebarWidth(1400, 1200)).toBe(880)
    expect(clampSidebarWidth(879.6, 1200)).toBe(880)
    expect(clampSidebarWidth(500, 1200)).toBe(500)
    expect(sidebarMax(400)).toBe(SIDEBAR_MIN)
    expect(SIDEBAR_MIN).toBe(200)
    expect(DETAIL_MIN).toBe(320)
    expect(SIDEBAR_DEFAULT).toBe(260)
  })

  it('parses the hidden flag: only "1" hides', () => {
    expect(parseSidebarHidden('1')).toBe(true)
    expect(parseSidebarHidden('0')).toBe(false)
    expect(parseSidebarHidden(null)).toBe(false)
    expect(parseSidebarHidden('true')).toBe(false)
  })

  it('parses a stored value, falling back to the default for junk', () => {
    expect(parseSidebarWidth('320')).toBe(320)
    expect(parseSidebarWidth('9999')).toBe(9999)
    expect(parseSidebarWidth('10')).toBe(SIDEBAR_MIN)
    expect(parseSidebarWidth(null)).toBe(SIDEBAR_DEFAULT)
    expect(parseSidebarWidth('abc')).toBe(SIDEBAR_DEFAULT)
  })
})
