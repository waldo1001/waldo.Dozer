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
    expect(src.indexOf('dialogEnd(', open)).toBeGreaterThan(open)
    expect(src.match(/dialogEnd\(/g)!.length).toBeGreaterThanOrEqual(2)
  })

  it('V3: the folder picker takes an optional list function that defaults to sessions.listFolders', () => {
    const src = read('remote/RemoteFolderPicker.tsx')
    expect(src).toContain('list?:')
    expect(src).toContain('list ?? api.sessions.listFolders')
  })
})
