import { describe, expect, it } from 'vitest'
import { friendlyError } from '../src/renderer/src/shell/errors'
import { SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, clampSidebarWidth, parseSidebarWidth } from '../src/renderer/src/shell/sidebarWidth'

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
  it('clamps to 200..400', () => {
    expect(clampSidebarWidth(50)).toBe(SIDEBAR_MIN)
    expect(clampSidebarWidth(999)).toBe(SIDEBAR_MAX)
    expect(clampSidebarWidth(300.4)).toBe(300)
    expect(SIDEBAR_MIN).toBe(200)
    expect(SIDEBAR_MAX).toBe(400)
    expect(SIDEBAR_DEFAULT).toBe(260)
  })

  it('parses a stored value, falling back to the default for junk', () => {
    expect(parseSidebarWidth('320')).toBe(320)
    expect(parseSidebarWidth('9999')).toBe(SIDEBAR_MAX)
    expect(parseSidebarWidth(null)).toBe(SIDEBAR_DEFAULT)
    expect(parseSidebarWidth('abc')).toBe(SIDEBAR_DEFAULT)
  })
})
