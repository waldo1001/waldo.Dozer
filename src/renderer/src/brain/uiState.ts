import type { SessionId } from '../../../shared/contracts'

export interface BrainUi {
  openId: SessionId | null
  /** P20: always starts off. */
  needsOnly: boolean
  is3d: boolean
}

export const initialBrainUi: BrainUi = { openId: null, needsOnly: false, is3d: false }

export type BrainUiAction = { type: 'open'; id: SessionId } | { type: 'close' } | { type: 'toggleNeeds' } | { type: 'set3d'; is3d: boolean }

export function brainUiReducer(state: BrainUi, action: BrainUiAction): BrainUi {
  switch (action.type) {
    case 'open':
      return { ...state, openId: action.id }
    case 'close':
      return { ...state, openId: null }
    case 'toggleNeeds':
      return { ...state, needsOnly: !state.needsOnly }
    case 'set3d':
      return state.is3d === action.is3d ? state : { ...state, is3d: action.is3d }
  }
}
