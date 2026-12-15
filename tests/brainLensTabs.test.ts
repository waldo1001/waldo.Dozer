import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined } }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({}) }))
// A lens that is ready for this file only: the tab and the lens body show without 170 existing.
vi.mock('../src/renderer/src/brain/lenses/timeline/ready', () => ({ READY: true }))

import type { Account, BrainSnapshot, SessionSummary } from '../src/shared/contracts'
import { BrainScreenView, type BrainScreenHandlers } from '../src/renderer/src/brain/BrainScreen'
import { LensTabs, nextLens } from '../src/renderer/src/brain/lenses/LensTabs'
import { readyLenses } from '../src/renderer/src/brain/lenses/lens'
import { toBrainModel } from '../src/renderer/src/brain/model'
import { initialBrainUi } from '../src/renderer/src/brain/uiState'
import { summary } from './overviewHelpers'

const NOW = Date.parse('2026-11-24T12:00:00.000Z')
const acc = (id: string): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null })
const SNAP: BrainSnapshot = { links: [], pending: {}, lastOutput: {} }
const model = toBrainModel({ summaries: [summary({ id: 's1', title: 'Test-s1', accountId: 'a1', status: 'working' }) as SessionSummary], accounts: [acc('a1')], authByAccount: {}, usage: {}, snapshot: SNAP, doneSeenAt: {}, now: NOW })
const noop = (): void => undefined
const handlers: BrainScreenHandlers = { onClose: noop, onToggleNeeds: noop, onChooseView: noop, onOpenSession: noop }
const screen = (lens: 'planets' | 'timeline'): string =>
  renderToStaticMarkup(createElement(BrainScreenView, { model, ui: initialBrainUi, handlers, waiting: new Set<string>(), lens, onChooseLens: noop }))

describe('LensTabs (slice 169b B2)', () => {
  it('a tablist labelled Lens with one tab per ready lens; the chosen one is selected', () => {
    const out = renderToStaticMarkup(createElement(LensTabs, { lenses: ['accounts', 'spaces'], lens: 'spaces', onChoose: noop }))
    expect(out).toContain('role="tablist"')
    expect(out).toContain('aria-label="Lens"')
    expect(out.match(/role="tab"/g)).toHaveLength(2)
    expect(out).toMatch(/role="tab"[^>]*aria-selected="false"[^>]*>Accounts</)
    expect(out).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>Spaces</)
    expect(out).toContain('id="brain-tab-spaces"')
    expect(out).toContain('aria-controls="brain-lens-body"')
    expect(out).toMatch(/aria-selected="true"[^>]*tabindex="0"|tabindex="0"[^>]*aria-selected="true"/)
    expect(out).toMatch(/aria-selected="false"[^>]*tabindex="-1"|tabindex="-1"[^>]*aria-selected="false"/)
  })
  it('arrows move to the previous or next tab and wrap; Home and End go to the ends', () => {
    const l = ['accounts', 'spaces', 'timeline'] as const
    expect(nextLens(l, 'accounts', 'ArrowRight')).toBe('spaces')
    expect(nextLens(l, 'timeline', 'ArrowRight')).toBe('accounts')
    expect(nextLens(l, 'accounts', 'ArrowLeft')).toBe('timeline')
    expect(nextLens(l, 'spaces', 'Home')).toBe('accounts')
    expect(nextLens(l, 'spaces', 'End')).toBe('timeline')
    expect(nextLens(l, 'spaces', 'a')).toBeNull()
  })
})

describe('BrainScreenView with a lens (B2.3, B3.4, slice 178)', () => {
  it('Planets: the tabs, Needs me only, the slot of the tab tools and the lens body; no canvas stage of the screen', () => {
    const out = screen('planets')
    expect(out).toContain('role="tablist"')
    expect(out).toContain('Needs me only')
    expect(out).toContain('brain-tools')
    expect(out).toMatch(/id="brain-lens-body"[^>]*role="tabpanel"|role="tabpanel"[^>]*id="brain-lens-body"/)
    expect(out).toContain('aria-labelledby="brain-tab-planets"')
    expect(out).not.toContain('data-brain-stage')
  })
  it('a lens with a list of its own: no Needs me only, the tab panel body', () => {
    expect(readyLenses()).toContain('timeline')
    const out = screen('timeline')
    expect(out).not.toContain('Needs me only')
    expect(out).not.toContain('aria-label="Zoom"')
    expect(out).toMatch(/id="brain-lens-body"[^>]*role="tabpanel"|role="tabpanel"[^>]*id="brain-lens-body"/)
    expect(out).toContain('aria-labelledby="brain-tab-timeline"')
    expect(out).toContain('id="brain-tab-timeline"')
  })
  it('the tabs sit after the summary text and before the spacer', () => {
    const out = screen('planets')
    expect(out.indexOf('1 agents · 1 accounts')).toBeLessThan(out.indexOf('role="tablist"'))
    expect(out.indexOf('role="tablist"')).toBeLessThan(out.indexOf('brain-grow'))
  })
  it('Accounts and Spaces are not tabs any more', () => {
    const out = screen('planets')
    expect(out).toMatch(/role="tab"[^>]*>Planets</)
    expect(out).not.toMatch(/role="tab"[^>]*>Accounts</)
    expect(out).not.toMatch(/role="tab"[^>]*>Spaces</)
  })
})
