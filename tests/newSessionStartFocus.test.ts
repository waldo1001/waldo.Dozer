import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const source = strip(readFileSync(join(__dirname, '../src/renderer/src/overview/NewSessionDialog.tsx'), 'utf8'))

describe('New session dialog focuses Start (slice 157, P4)', () => {
  it('has a ref on the submit button', () => {
    expect(source).toMatch(/<button[^>]*ref=\{startRef\}[^>]*type="submit"|<button[^>]*type="submit"[^>]*ref=\{startRef\}/)
  })

  it('an effect focuses it once ready and not browsing', () => {
    const at = source.indexOf('startRef.current')
    expect(at).toBeGreaterThan(-1)
    expect(source).toContain('startRef.current?.focus()')
    expect(source).toMatch(/\[ready, browsing\]/)
    expect(source).toMatch(/if \(!ready \|\| browsing\)/)
  })
})
