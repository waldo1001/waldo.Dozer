import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ContextView } from '../src/renderer/src/panel/overview/ContextView'
import { contextColor } from '../src/renderer/src/panel/overview/contextColors'
import type { ContextUsageView } from '../src/shared/contracts'

const view = (over: Partial<ContextUsageView> = {}): ContextUsageView => ({
  percentage: 4,
  totalTokens: 40_000,
  maxTokens: 1_000_000,
  untilAutoCompact: 927_000,
  categories: [
    { id: 'system_tools', name: 'System tools', tokens: 13_000, kind: 'used' },
    { id: 'autocompact_buffer', name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer' },
    { id: 'system_tools_deferred', name: 'Deferred tools', tokens: 19_900, kind: 'deferred' },
    { id: 'free_space', name: 'Free space', tokens: 900_000, kind: 'free' }
  ],
  mcpTools: [],
  memoryFiles: [],
  at: '2026-11-06T10:00:00.000Z',
  live: true,
  ...over
})
const html = (v: ContextUsageView | null): string => renderToStaticMarkup(createElement(ContextView, { view: v }))

describe('ContextView', () => {
  it('header, footer and the deferred row below the bar with a dash as its share', () => {
    const out = html(view())
    expect(out).toContain('4% used')
    expect(out).toContain('40.0k / 1M')
    expect(out).toContain('927.0k until auto-compact')
    const deferred = out.indexOf('Deferred tools')
    expect(deferred).toBeGreaterThan(out.indexOf('Free space') - 1)
    expect(out.slice(deferred)).toContain('—')
  })
  it('over the limit: warning text and a full bar', () => {
    const out = html(view({ totalTokens: 1_200_000, maxTokens: 1_000_000, percentage: 120 }))
    expect(out).toContain('over the window by 200.0k')
    expect(out).toContain('ctx-over')
  })
  it('no auto-compact line without a threshold', () => {
    expect(html(view({ untilAutoCompact: null }))).not.toContain('until auto-compact')
  })
  it('null is "Starts with the first message"; a stale view says as of the time', () => {
    expect(html(null)).toContain('Starts with the first message')
    expect(html(view({ live: false }))).toContain('as of')
    expect(html(view({ live: true }))).not.toContain('as of')
  })
  it('unknown ids get the neutral grey; known ids a colour of their own', () => {
    expect(contextColor('brand_new')).toBe(contextColor(null))
    expect(contextColor('system_tools')).not.toBe(contextColor('brand_new'))
    expect(contextColor('skills')).not.toBe(contextColor('system_tools'))
  })
})
