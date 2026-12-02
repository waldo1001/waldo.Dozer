import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** Slice 135b: source-level checks of the wiring (the app is smoke-tested without a remote host). */
const read = (p: string): string => readFileSync(new URL(`../src/renderer/src/${p}`, import.meta.url), 'utf8')

describe('slice 135b: wiring', () => {
  it('V1: the space menu offers one item per host, only while the window shows This Mac', () => {
    const src = read('spaces/SpacesSection.tsx')
    expect(src).toContain('New session on ${')
    expect(src).toContain('showsHost')
    expect(src).toContain('menuItemState(')
  })

  it('V2: Start sets the inline target before opening the row, and ends the dialog after; cancel ends it too', () => {
    const src = read('remote/StartOnHostDialog.tsx')
    const set = src.indexOf('setInline(')
    const open = src.indexOf('openRemoteRow(')
    expect(set).toBeGreaterThan(-1)
    expect(open).toBeGreaterThan(set)
    expect(src.indexOf('endDialog()', open)).toBeGreaterThan(open)
    expect(src.slice(src.indexOf('function close()'))).toMatch(/function close\(\)[\s\S]*?endDialog\(\)/)
  })

  it('V3: the folder picker takes an optional list function that defaults to sessions.listFolders', () => {
    const src = read('remote/RemoteFolderPicker.tsx')
    expect(src).toContain('list?:')
    expect(src).toContain('list ?? api.sessions.listFolders')
  })

  const dialog = (): string => read('remote/StartOnHostDialog.tsx')
  const bodyOf = (src: string, head: string): string => {
    const i = src.indexOf(head)
    expect(i).toBeGreaterThan(-1)
    return src.slice(i, src.indexOf('\n  }\n', i))
  }

  it('V4 (FIX 1): every close path is ignored while Start runs', () => {
    const src = dialog()
    expect(bodyOf(src, 'function close()')).toMatch(/busyRef\.current[\s\S]*return/)
    expect(src).toMatch(/disabled=\{busy\}/)
  })

  it('V5 (FIX 1): dialogEnd is called from one place, guarded by a single endedRef', () => {
    const src = dialog()
    expect(src.match(/api\.remote\.dialogEnd\(/g)!.length).toBe(1)
    expect(bodyOf(src, 'function endDialog()')).toContain('endedRef.current')
  })

  it('V6 (FIX 3): the effect cleanup gives the full connection back', () => {
    expect(dialog()).toMatch(/return \(\) => \{[^}]*endDialog\(\)/)
  })

  it('V7 (FIX 4): once startOnHost returned a summary it is never called again', () => {
    const src = dialog()
    const guard = src.indexOf('startedRef.current')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(src.indexOf('api.remote.startOnHost('))
    expect(src).toMatch(/startedRef\.current = /)
  })

  it('V8 (FIX 2): Escape closes from anywhere (a window listener), not only with focus in the form', () => {
    const src = dialog()
    expect(src).toContain("addEventListener('keydown'")
    expect(src).toContain("'Escape'")
  })
})
