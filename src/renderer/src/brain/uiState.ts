import type { SessionId } from '../../../shared/contracts'
import type { ScreenPoint } from './frame'

export interface BrainUi {
  hoverId: SessionId | null
  openId: SessionId | null
  /** P20: always starts off. */
  needsOnly: boolean
  is3d: boolean
  /** Position of the hover card in the stage, CSS pixels. */
  hx: number
  hy: number
  /** B7.3: set when Allow or Deny was rejected. */
  answerError: string | null
}

export const initialBrainUi: BrainUi = { hoverId: null, openId: null, needsOnly: false, is3d: false, hx: 12, hy: 12, answerError: null }

export type BrainUiAction =
  | { type: 'hover'; id: SessionId; hx: number; hy: number }
  | { type: 'leave'; id: SessionId }
  | { type: 'open'; id: SessionId }
  | { type: 'close' }
  | { type: 'toggleNeeds' }
  | { type: 'set3d'; is3d: boolean }
  | { type: 'answerError'; message: string | null }

export function brainUiReducer(state: BrainUi, action: BrainUiAction): BrainUi {
  switch (action.type) {
    case 'hover':
      return { ...state, hoverId: action.id, hx: action.hx, hy: action.hy }
    case 'leave':
      return state.hoverId === action.id ? { ...state, hoverId: null } : state
    case 'open':
      return { ...state, openId: action.id, hoverId: null, answerError: null }
    case 'close':
      return { ...state, openId: null, answerError: null }
    case 'toggleNeeds':
      return { ...state, needsOnly: !state.needsOnly }
    case 'set3d':
      return state.is3d === action.is3d ? state : { ...state, is3d: action.is3d }
    case 'answerError':
      return { ...state, answerError: action.message }
  }
}

export const CARD_W = 300

/** Prototype `hoverOn`: right of the neuron, flipped to its left near the edge; kept inside the stage. */
export function cardPosition(q: ScreenPoint | undefined, width: number, height: number): { hx: number; hy: number } {
  if (!q) return { hx: 12, hy: 12 }
  let x = q.x + q.r + 16
  if (x + CARD_W > width) x = q.x - q.r - 16 - CARD_W
  x = Math.max(8, x)
  const y = Math.max(8, Math.min(height - 170, q.y - 24))
  return { hx: Math.round(x), hy: Math.round(y) }
}
