import type { Space } from '../../../shared/contracts'
import { rankByQuery } from '../overview/fuzzy'

/** Slice 157 (rule 9, 10): Ctrl+R asks the Spaces section to focus its filter field. */
export const SPACES_FILTER_FOCUS_EVENT = 'dozer:spaces-filter-focus'

/** The filter field of the Spaces section: its text, what the tree filters by, the dropdown and its highlighted row. */
export interface PickState {
  text: string
  applied: string
  open: boolean
  active: number | null
}

/** Slice 263 (decision 1801 revised): the state after a pick: an empty field and an unfiltered tree. */
export const AFTER_PICK: PickState = { text: '', applied: '', open: false, active: null }

export type PickKey = 'ArrowDown' | 'ArrowUp' | 'Enter' | 'Escape'

export type PickResult =
  | { kind: 'state'; state: PickState }
  | { kind: 'pick'; space: Space; state: PickState }
  | { kind: 'blur'; state: PickState }

/** P2, P10, P11: the visible spaces (favorites first, then by name), best fuzzy match of the name first; every match, no cap. */
export function quickPickRows(spaces: readonly Space[], text: string): Space[] {
  const ordered = spaces
    .filter((s) => !s.hidden)
    .sort((a, b) => Number(b.favorite === true) - Number(a.favorite === true) || a.name.localeCompare(b.name) || a.path.localeCompare(b.path))
  return rankByQuery(text, ordered, (s) => [s.name])
}

/** P3, P8, P15: typing opens the dropdown and clears the highlight; a blank field unfilters the tree and closes. */
export function onPickText(state: PickState, value: string): PickState {
  if (value.trim() === '') return { text: value, applied: '', open: false, active: null }
  return { text: value, applied: state.applied, open: true, active: null }
}

/** One key in the field: the new state, or a pick of the highlighted row, or the second Escape that leaves the field. */
export function nextPickState(state: PickState, key: PickKey, rows: readonly Space[]): PickResult {
  switch (key) {
    case 'ArrowDown': {
      if (rows.length === 0) return { kind: 'state', state }
      if (!state.open) return { kind: 'state', state: { ...state, open: true, active: 0 } }
      return { kind: 'state', state: { ...state, active: state.active === null ? 0 : Math.min(state.active + 1, rows.length - 1) } }
    }
    case 'ArrowUp':
      if (!state.open || state.active === null) return { kind: 'state', state }
      return { kind: 'state', state: { ...state, active: Math.max(state.active - 1, 0) } }
    case 'Enter': {
      const row = state.open && state.active !== null ? rows[state.active] : undefined
      if (row) return { kind: 'pick', space: row, state: AFTER_PICK }
      return { kind: 'state', state: { ...state, applied: state.text, open: false, active: null } }
    }
    case 'Escape':
      if (state.open) return { kind: 'state', state: { ...state, open: false, active: null } }
      return { kind: 'blur', state: { text: '', applied: '', open: false, active: null } }
  }
}
