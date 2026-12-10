import { describe, expect, it } from 'vitest'
import { nextPickState, onPickText, quickPickRows, SPACES_FILTER_FOCUS_EVENT, type PickState } from '../src/renderer/src/spaces/quickPick'
import type { Space } from '../src/shared/contracts'

function space(name: string, over: Partial<Space> = {}): Space {
  return { path: `/w/${name}`, name, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false, ...over }
}

const list = [space('b'), space('a', { favorite: true }), space('dynex'), space('hidden-dyn', { hidden: true })]
const state = (over: Partial<PickState> = {}): PickState => ({ text: '', applied: '', open: false, active: null, ...over })
const rows3 = [space('a'), space('b'), space('c')]

describe('quickPickRows (slice 157, P2, P10, P11)', () => {
  it('an empty text lists the visible spaces, favorites first, then by name; hidden ones are gone', () => {
    expect(quickPickRows(list, '').map((s) => s.name)).toEqual(['a', 'b', 'dynex'])
  })

  it('fuzzy matches the name and drops non-matches', () => {
    expect(quickPickRows(list, 'dnx').map((s) => s.name)).toEqual(['dynex'])
    expect(quickPickRows(list, 'zzz')).toEqual([])
  })
})

describe('onPickText (P3, P8, P14, P15)', () => {
  it('typing opens the dropdown, clears the highlight and keeps the applied filter', () => {
    expect(onPickText(state({ applied: 'x', active: 2 }), 'dy')).toEqual({ text: 'dy', applied: 'x', open: true, active: null })
  })

  it('a blank text unfilters at once and closes', () => {
    const next = onPickText(state({ applied: 'x', open: true, active: 1 }), '  ')
    expect(next.applied).toBe('')
    expect(next.open).toBe(false)
  })
})

describe('nextPickState (P1, P5, P6, P14, P16)', () => {
  it('ArrowDown from closed opens on the first row', () => {
    const r = nextPickState(state(), 'ArrowDown', rows3)
    expect(r).toEqual({ kind: 'state', state: state({ open: true, active: 0 }) })
  })

  it('ArrowDown moves down and stays on the last row; ArrowUp stays on the first', () => {
    const open = state({ open: true, active: null })
    const first = nextPickState(open, 'ArrowDown', rows3)
    expect(first.kind === 'state' && first.state.active).toBe(0)
    const last = nextPickState(state({ open: true, active: 2 }), 'ArrowDown', rows3)
    expect(last.kind === 'state' && last.state.active).toBe(2)
    const up = nextPickState(state({ open: true, active: 0 }), 'ArrowUp', rows3)
    expect(up.kind === 'state' && up.state.active).toBe(0)
    const back = nextPickState(state({ open: true, active: 2 }), 'ArrowUp', rows3)
    expect(back.kind === 'state' && back.state.active).toBe(1)
  })

  it('ArrowDown closed with no rows leaves the state alone', () => {
    const s = state({ text: 'zzz' })
    expect(nextPickState(s, 'ArrowDown', [])).toEqual({ kind: 'state', state: s })
  })

  it('Enter on the highlighted row picks it, clears the field and keeps the applied filter', () => {
    const r = nextPickState(state({ text: 'x', applied: 'keep', open: true, active: 1 }), 'Enter', rows3)
    expect(r.kind).toBe('pick')
    if (r.kind !== 'pick') return
    expect(r.space).toBe(rows3[1])
    expect(r.state).toEqual({ text: '', applied: 'keep', open: false, active: null })
  })

  it('Enter with no highlighted row filters the tree by the text', () => {
    const r = nextPickState(state({ text: 'dy', open: true, active: null }), 'Enter', rows3)
    expect(r.kind).toBe('state')
    expect(r.state.applied).toBe('dy')
    expect(r.state.open).toBe(false)
  })

  it('Escape with the dropdown open closes it and changes nothing else', () => {
    const r = nextPickState(state({ text: 'dy', applied: 'q', open: true, active: 1 }), 'Escape', rows3)
    expect(r).toEqual({ kind: 'state', state: { text: 'dy', applied: 'q', open: false, active: null } })
  })

  it('Escape with it closed clears the field and the filter and leaves the field', () => {
    const r = nextPickState(state({ text: 'dy', applied: 'q' }), 'Escape', rows3)
    expect(r.kind).toBe('blur')
    expect(r.state.text).toBe('')
    expect(r.state.applied).toBe('')
  })

  it('exposes the focus event name', () => {
    expect(SPACES_FILTER_FOCUS_EVENT).toBe('claunes:spaces-filter-focus')
  })
})
