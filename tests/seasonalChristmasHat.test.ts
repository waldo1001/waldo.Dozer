import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { christmas } from '../src/renderer/src/seasonal/packs/christmas'

const root = join(__dirname, '..')

describe('Christmas hat on the teal upright (slice 195)', () => {
  it('B1: the Dock icon hat sits on the upright (x 226 to 355, right edge at most 415, rotation within 20 degrees)', () => {
    const svg = readFileSync(join(root, 'resources/seasonal/christmas.svg'), 'utf8')
    const m = svg.match(/<g transform="translate\((-?[\d.]+) (-?[\d.]+)\)(?: rotate\((-?[\d.]+)[^)]*\))?">\s*<svg [^>]*width="([\d.]+)"/)
    expect(m, 'hat group with translate and inner svg width').not.toBeNull()
    const x = Number(m![1])
    const angle = Number(m![3] ?? 0)
    const width = Number(m![4])
    expect(x + width / 2).toBeGreaterThanOrEqual(226)
    expect(x + width / 2).toBeLessThanOrEqual(355)
    expect(x + width).toBeLessThanOrEqual(415)
    expect(Math.abs(angle)).toBeLessThanOrEqual(20)
  })

  it('B2: the sidebar hat sits on the upright of the 22 px mark', () => {
    const html = renderToStaticMarkup(createElement(christmas.MarkObject))
    const style = html.match(/style="([^"]*)"/)?.[1] ?? ''
    const px = (name: string): number => {
      const v = style.match(new RegExp(`(?:^|;)${name}:(-?[\\d.]+)px`))
      expect(v, `${name} in "${style}"`).not.toBeNull()
      return Number(v![1])
    }
    const left = px('left')
    const width = px('width')
    const top = px('top')
    const rot = Number(style.match(/rotate\((-?[\d.]+)deg\)/)?.[1] ?? 0)
    expect(left + width).toBeLessThanOrEqual(10)
    expect(left + width / 2).toBeGreaterThanOrEqual(4.9)
    expect(left + width / 2).toBeLessThanOrEqual(7.6)
    expect(Math.abs(rot)).toBeLessThanOrEqual(20)
    expect(top).toBeGreaterThanOrEqual(-11)
    expect(top).toBeLessThanOrEqual(-6)
  })

  it('christmas.png is a 1024 x 1024 PNG', () => {
    const buf = readFileSync(join(root, 'resources/seasonal/christmas.png'))
    expect([...buf.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(buf.readUInt32BE(16)).toBe(1024)
    expect(buf.readUInt32BE(20)).toBe(1024)
  })
})
