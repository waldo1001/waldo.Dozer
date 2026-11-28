import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8')

describe('createWindow on Windows (slice 117a, B3)', () => {
  it('hides the menu bar only under a win32 condition', () => {
    const at = source.indexOf('autoHideMenuBar')
    expect(at).toBeGreaterThan(-1)
    expect(source.slice(Math.max(0, at - 200), at)).toContain("'win32'")
    expect(source.indexOf('autoHideMenuBar', at + 1)).toBe(-1)
  })
  it('keeps the hiddenInset title bar style', () => {
    expect(source).toContain("titleBarStyle: 'hiddenInset'")
  })
})
