import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('src/main/index.ts (slice 114a)', () => {
  const src = readFileSync(resolve(__dirname, '../src/main/index.ts'), 'utf8')
  const start = src.indexOf('} else if (primary) {')
  const branch = src.slice(start, src.indexOf('another copy runs', start))

  it('the primary branch calls ensurePrivateFolders before main(), which only runs on null', () => {
    expect(start).toBeGreaterThan(-1)
    const ensure = branch.indexOf('ensurePrivateFolders(')
    expect(ensure).toBeGreaterThan(-1)
    expect(ensure).toBeLessThan(branch.indexOf('main()'))
    expect(branch).toMatch(/=== null/)
    expect(branch.indexOf('main()')).toBe(branch.lastIndexOf('main()'))
  })

  it('the failure path shows the dialog, writes stderr and exits 78', () => {
    expect(branch).toContain('Dozer could not start')
    expect(branch).toContain('could not make ')
    expect(branch).toContain('. Nothing was started.')
    expect(branch).toContain('dialog.showErrorBox(')
    expect(branch).toContain('app.exit(78)')
    expect(branch).toContain("'a data folder is not private'")
  })

  it('the folder list is the home, then userData', () => {
    // Slice 190e: the layout copy before it also names userData, so look at the list itself.
    const list = branch.slice(branch.indexOf('ensurePrivateFolders('))
    const a = list.indexOf('paths.home(process.env)')
    expect(a).toBeGreaterThan(-1)
    expect(list.indexOf("app.getPath('userData')")).toBeGreaterThan(a)
  })
})
