import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCopyLinkController, type CopyLinkState } from '../src/renderer/src/sessionLinks/CopyLinkItem'
import { CopyPathItem, copyPathLabel } from '../src/renderer/src/spaces/CopyPathItem'

const ROOT = join(__dirname, '../src/renderer/src')
const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const src = (path: string): string => strip(readFileSync(join(ROOT, path), 'utf8'))
const PATH = '/Users/test/My Repo'

describe('Copy path of a space (slice 54)', () => {
  it('copyPathLabel: idle, copied, failed', () => {
    expect(copyPathLabel('idle')).toBe('Copy path')
    expect(copyPathLabel('copied')).toBe('Copied')
    expect(copyPathLabel('failed')).toBe('Could not copy')
  })

  it('the item renders a menuitem button and writes nothing on render', () => {
    const write = vi.fn(async (_text: string) => undefined)
    const html = renderToStaticMarkup(createElement(CopyPathItem, { path: PATH, onDone: vi.fn(), write }))
    expect(html).toContain('role="menuitem"')
    expect(html).toContain('type="button"')
    expect(html).toContain('>Copy path<')
    expect(write).not.toHaveBeenCalled()
  })

  describe('controller with the path', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('a resolving write: the raw path once, Copied, onDone at 800 ms', async () => {
      const write = vi.fn(async (_text: string) => undefined)
      const onDone = vi.fn()
      const states: CopyLinkState[] = []
      const controller = createCopyLinkController({ link: PATH, write, onState: (s) => states.push(s), onDone })
      await controller.copy()
      expect(write).toHaveBeenCalledTimes(1)
      expect(write).toHaveBeenCalledWith('/Users/test/My Repo')
      expect(states).toEqual(['copied'])
      vi.advanceTimersByTime(799)
      expect(onDone).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(onDone).toHaveBeenCalledTimes(1)
    })

    it('a rejecting write: Could not copy, onDone never called', async () => {
      const onDone = vi.fn()
      const states: CopyLinkState[] = []
      const controller = createCopyLinkController({ link: PATH, write: async () => Promise.reject(new Error('denied')), onState: (s) => states.push(s), onDone })
      await controller.copy()
      vi.advanceTimersByTime(2000)
      expect(states).toEqual(['failed'])
      expect(onDone).not.toHaveBeenCalled()
    })
  })

  it('SpacesSection puts the item first in the space menu', () => {
    const text = src('spaces/SpacesSection.tsx')
    const item = '<CopyPathItem path={space.path} onDone={() => onOpenMenu(false)} />'
    expect(text).toContain(item)
    expect(text.indexOf(item)).toBeGreaterThan(text.indexOf('className="sp-menu"'))
    expect(text.indexOf(item)).toBeLessThan(text.indexOf('Default profile'))
  })

  it('CopyPathItem hands the raw path to the controller: no tilde, no replace', () => {
    const text = src('spaces/CopyPathItem.tsx')
    expect(text).toContain('createCopyLinkController(')
    expect(text).toMatch(/link: (props\.)?path[,\s]/)
    expect(text).not.toContain("'~'")
    expect(text).not.toContain('replace(')
  })

  it('CopyPathItem is used only by the space menu', () => {
    const files = (readdirSync(ROOT, { recursive: true }) as string[]).filter((f) => /\.(tsx?|css)$/.test(f) && statSync(join(ROOT, f)).isFile())
    const users = files.map((f) => f.replaceAll('\\', '/')).filter((f) => readFileSync(join(ROOT, f), 'utf8').includes('CopyPathItem')).sort()
    expect(users).toEqual(['spaces/CopyPathItem.tsx', 'spaces/SpacesSection.tsx'])
  })
})
