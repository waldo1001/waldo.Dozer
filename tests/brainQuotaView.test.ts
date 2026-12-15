import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// A tiny hook runtime (the repo has no jsdom or hook renderer): enough to run QuotaLens, its state and its effects.
const h = vi.hoisted(() => {
  const rt = { slots: [] as unknown[], idx: 0, effects: [] as Array<() => void>, dirty: false }
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean => a !== undefined && b !== undefined && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
  const memo = <T,>(make: () => T, deps: readonly unknown[]): T => {
    const i = rt.idx++
    const prev = rt.slots[i] as { value: T; deps: readonly unknown[] } | undefined
    if (prev !== undefined && same(prev.deps, deps)) return prev.value
    const slot = { value: make(), deps }
    rt.slots[i] = slot
    return slot.value
  }
  return {
    rt,
    useState: <T,>(init: T | (() => T)): [T, (u: T | ((p: T) => T)) => void] => {
      const i = rt.idx++
      if (rt.slots[i] === undefined) rt.slots[i] = { value: typeof init === 'function' ? (init as () => T)() : init }
      const slot = rt.slots[i] as { value: T }
      return [
        slot.value,
        (u) => {
          const next = typeof u === 'function' ? (u as (p: T) => T)(slot.value) : u
          if (!Object.is(next, slot.value)) {
            slot.value = next
            rt.dirty = true
          }
        }
      ]
    },
    useMemo: memo,
    useCallback: <T,>(fn: T, deps: readonly unknown[]): T => memo(() => fn, deps),
    useRef: <T,>(init: T): { current: T } => memo(() => ({ current: init }), []),
    useEffect: (fn: () => void, deps: readonly unknown[]): void => {
      const i = rt.idx++
      const prev = rt.slots[i] as { deps: readonly unknown[] } | undefined
      if (prev !== undefined && same(prev.deps, deps)) return
      rt.slots[i] = { deps }
      rt.effects.push(fn)
    }
  }
})
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return { ...actual, default: actual, useState: h.useState, useMemo: h.useMemo, useCallback: h.useCallback, useRef: h.useRef, useEffect: h.useEffect }
})

const world = vi.hoisted(() => ({
  samples: {} as Record<string, unknown[]>,
  calls: [] as string[],
  handlers: [] as Array<(payload: { accountId: string }) => void>
}))
vi.mock('../src/renderer/src/lib/api', () => ({
  api: {
    usage: {
      samples: (id: string) => {
        world.calls.push(`samples:${id}`)
        return Promise.resolve(world.samples[id] ?? [])
      },
      fetch: () => {
        world.calls.push('fetch')
        return Promise.reject(new Error('never'))
      },
      get: () => {
        world.calls.push('get')
        return Promise.reject(new Error('never'))
      }
    },
    on: (event: string, handler: (payload: { accountId: string }) => void) => {
      if (event === 'usage:changed') world.handlers.push(handler)
      return () => undefined
    }
  }
}))

import type { Account, UsageSample } from '../src/shared/contracts'
import type { LensProps } from '../src/renderer/src/brain/lenses/lens'
import { QuotaLens } from '../src/renderer/src/brain/lenses/quota/QuotaLens'
import type { BrainModelInput, BrainNeuron } from '../src/renderer/src/brain/model'
import { PALETTES } from '../src/shared/themes'

const at = (hh: number, mm = 0): number => new Date(2026, 11, 14, hh, mm).getTime()
const acc: Account = { id: 'a1', label: 'Test-a1', configDir: '/scratch/a1', lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null }
const model: BrainModelInput = {
  neurons: [{ id: 's1', title: 'Test-session', accountId: 'a1', tokens: 412_000, look: 'working' } as BrainNeuron],
  accounts: [{ id: 'a1', label: 'Test-a1', line1: 'Test-a1', line2: '', hue: 1, intensity: 0, arcs: [] }],
  links: [],
  big: false,
  maxTokens: 412_000,
  needsCount: 0
}
const sample = (when: number, percent: number, second = 22): UsageSample => ({
  at: new Date(when).toISOString(),
  windows: [
    { key: 'five_hour', label: '5h', percent, resetsAt: new Date(at(15, 30)).toISOString() },
    { key: 'seven_day', label: '7d', percent: second, resetsAt: null }
  ]
})
const opened: string[] = []
const props = (accounts: Account[] = [acc]): LensProps =>
  ({ model, summaries: [], accounts, profiles: [], authByAccount: {}, spaces: [], chatFolder: '/scratch/chat', light: false, palette: PALETTES.dark, needsOnly: false, toolsEl: null, planetsGroup: 'account', is3d: false, onChooseView: () => undefined, waiting: new Set(), now: at(14), onOpen: (id: string) => opened.push(id), onOpenSession: () => undefined }) as LensProps

/** Renders QuotaLens through the tiny runtime until its effects and their answers settled, then to markup. */
async function mount(p: LensProps): Promise<string> {
  for (let round = 0; round < 6; round++) {
    h.rt.idx = 0
    h.rt.dirty = false
    QuotaLens(p)
    const effects = h.rt.effects.splice(0)
    for (const fn of effects) fn()
    await new Promise((r) => setTimeout(r, 0))
    if (!h.rt.dirty && effects.length === 0) break
  }
  h.rt.idx = 0
  return renderToStaticMarkup(createElement('div', null, QuotaLens(p)))
}

beforeEach(() => {
  h.rt.slots = []
  h.rt.idx = 0
  h.rt.effects = []
  h.rt.dirty = false
  world.samples = {}
  world.calls = []
  world.handlers = []
  opened.length = 0
})

describe('QuotaLens (slice 172)', () => {
  it('a warning card: the big number, both windows, the status, a dotted reset line and the reset label', async () => {
    world.samples = { a1: [sample(at(13), 46), sample(at(13, 30), 58), sample(at(14), 70)] }
    const html = await mount(props())
    expect(html).toContain('>70%<')
    expect(html).toContain('of 5h · 7d 22%')
    expect(html).toContain('⚠ at this rate: 100% at 15:15')
    expect(html).toContain('class="brain-quota-reset"')
    expect(html).toContain('reset 15:30')
    expect(html).toContain('Test-a1 hits 100% around 15:15, 15m before its reset.')
    expect(html).toContain('Sessions by tokens (bright = working)')
    // Slice 176 B2: the warning text uses the theme's needs colour, the line the account slot.
    expect(html).toContain(`color:${PALETTES.dark.agents.needs}`)
    expect(html).toContain(`stroke="${PALETTES.dark.agents.accounts[0]}"`)
    expect(html).toContain('Test-session')
    expect(html).toContain('412k')
  })

  it('no samples: only the empty text', async () => {
    const html = await mount(props())
    expect(html).toContain('No usage figures yet. They arrive when a session of the account starts or finishes a turn.')
    expect(html).not.toContain('brain-quota-card')
    expect(html).not.toContain('No account is on track')
  })

  it('never fetches usage: only samples is called, for each live account, and again on usage:changed', async () => {
    world.samples = { a1: [sample(at(13), 40), sample(at(14), 50)] }
    await mount(props([acc, { ...acc, id: 'gone', deletedAt: '2026-02-01T00:00:00.000Z' }]))
    expect(world.calls).toEqual(['samples:a1'])
    world.handlers.forEach((fn) => fn({ accountId: 'a1' }))
    await new Promise((r) => setTimeout(r, 0))
    expect(world.calls).toEqual(['samples:a1', 'samples:a1'])
    expect(world.calls).not.toContain('fetch')
    expect(world.calls).not.toContain('get')
  })

  it('a quiet card carries no warning class and the no-warning headline', async () => {
    world.samples = { a1: [sample(at(13), 10), sample(at(14), 12)] }
    const html = await mount(props())
    expect(html).toContain('No account is on track to hit its limit before reset.')
    expect(html).not.toContain('brain-quota-warn')
  })
})
