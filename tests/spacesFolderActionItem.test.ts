import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({
  api: { files: { revealSpace: vi.fn(), openSpaceInVsCode: vi.fn() }, on: () => () => undefined }
}))

import { FolderActionItem, folderActionLabel } from '../src/renderer/src/spaces/FolderActionItem'

const ROOT = join(__dirname, '../src/renderer/src')
const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const src = (path: string): string => strip(readFileSync(join(ROOT, path), 'utf8'))

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? files(full) : [full]
  })
}

describe('FolderActionItem (slice 89)', () => {
  it('folderActionLabel', () => {
    expect(folderActionLabel('Reveal in Finder', { kind: 'idle' })).toBe('Reveal in Finder')
    expect(folderActionLabel('Reveal in Finder', { kind: 'pending' })).toBe('Reveal in Finder')
    expect(folderActionLabel('Reveal in Finder', { kind: 'failed', message: 'That folder no longer exists' })).toBe('That folder no longer exists')
  })

  it('renders a menuitem button and runs nothing on render', () => {
    const run = vi.fn(async () => undefined)
    const done = vi.fn()
    const html = renderToStaticMarkup(createElement(FolderActionItem, { label: 'Open in VS Code', run, onDone: done }))
    expect(html).toContain('type="button"')
    expect(html).toContain('role="menuitem"')
    expect(html).toContain('>Open in VS Code</button>')
    expect(run).not.toHaveBeenCalled()
    expect(done).not.toHaveBeenCalled()
  })

  it('SpacesSection: order of the menu items', () => {
    const text = src('spaces/SpacesSection.tsx')
    const at = ['<CopyPathItem', 'label="Reveal in Finder"', 'label="Open in VS Code"', 'Default profile', 'Hide space'].map((s) => text.indexOf(s))
    expect(at.every((i) => i >= 0)).toBe(true)
    for (let i = 1; i < at.length; i++) expect(at[i] as number).toBeGreaterThan(at[i - 1] as number)
  })

  it('SpacesSection: wiring', () => {
    const text = src('spaces/SpacesSection.tsx')
    expect(text).toContain('api.files.revealSpace(space.path)')
    expect(text).toContain('api.files.openSpaceInVsCode(space.path)')
    const uses = text.match(/<FolderActionItem[\s\S]*?\/>/g) ?? []
    expect(uses).toHaveLength(2)
    for (const use of uses) expect(use).toContain('onDone={() => onOpenMenu(false)}')
  })

  it('FolderActionItem source: pending guard, errorText, onDone only on resolve', () => {
    const text = src('spaces/FolderActionItem.tsx')
    expect(text).toMatch(/state\.kind === 'pending'\)\s*return/)
    expect(text).toContain('errorText(')
    expect(text.match(/onDoneRef\.current\(\)/g) ?? []).toHaveLength(1)
    expect(text.indexOf('.then')).toBeLessThan(text.indexOf('onDoneRef.current()'))
    expect(text.indexOf('onDoneRef.current()')).toBeLessThan(text.indexOf('.catch'))
  })

  it('used only in SpacesSection', () => {
    const users = files(ROOT)
      .filter((f) => /\.tsx?$/.test(f) && readFileSync(f, 'utf8').includes('FolderActionItem'))
      .map((f) => f.slice(ROOT.length + 1).replaceAll('\\', '/'))
      .sort()
    expect(users).toEqual(['spaces/FolderActionItem.tsx', 'spaces/SpacesSection.tsx'])
  })
})
