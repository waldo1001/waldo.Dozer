import { describe, expect, it } from 'vitest'
import { badgeDescription, badgeText, drawBadge } from '../src/renderer/src/overview/badgeImage'

function fakeDocument(): { doc: Document; canvas: Record<string, unknown>; fills: string[]; texts: Array<{ text: string; font: string; fill: string }> } {
  const fills: string[] = []
  const texts: Array<{ text: string; font: string; fill: string }> = []
  const ctx: Record<string, unknown> = {
    beginPath: () => undefined,
    arc: () => undefined,
    fill: () => fills.push(String(ctx.fillStyle)),
    fillText: (text: string) => texts.push({ text, font: String(ctx.font), fill: String(ctx.fillStyle) })
  }
  const canvas: Record<string, unknown> = { width: 0, height: 0, getContext: () => ctx, toDataURL: (type: string) => `data:${type};base64,FAKE` }
  const doc = { createElement: (tag: string) => (tag === 'canvas' ? canvas : undefined) } as unknown as Document
  return { doc, canvas, fills, texts }
}

describe('badge image (slice 119b, B7)', () => {
  it('badgeText: empty, 1-9, 9+', () => {
    expect(badgeText(0)).toBe('')
    expect(badgeText(1)).toBe('1')
    expect(badgeText(9)).toBe('9')
    expect(badgeText(10)).toBe('9+')
  })
  it('badgeDescription is singular or plural', () => {
    expect(badgeDescription(1)).toBe('1 session waiting for you')
    expect(badgeDescription(3)).toBe('3 sessions waiting for you')
  })
  it('drawBadge paints a red circle and the white number on a 16 x dpr canvas', () => {
    const { doc, canvas, fills, texts } = fakeDocument()
    const url = drawBadge(3, 2, doc)
    expect(canvas.width).toBe(32)
    expect(canvas.height).toBe(32)
    expect(fills[0]).toBe('#C42B1C')
    expect(texts).toEqual([{ text: '3', font: 'bold 22px "Segoe UI", sans-serif', fill: '#FFFFFF' }])
    expect(url).toBe('data:image/png;base64,FAKE')
  })
  it('two characters use the smaller font', () => {
    const { doc, texts } = fakeDocument()
    drawBadge(12, 1, doc)
    expect(texts[0]).toMatchObject({ text: '9+', font: 'bold 8.5px "Segoe UI", sans-serif' })
  })
})
