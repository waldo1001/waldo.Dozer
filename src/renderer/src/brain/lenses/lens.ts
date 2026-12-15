import type { Account, AccountId, AccountStatus, BrainLens, Profile, SessionId, SessionSummary, Space } from '../../../../shared/contracts'
import type { BrainModelInput } from '../model'
import { READY as MAP_READY } from './map/ready'
import { READY as NEEDS_READY } from './needs/ready'
import { READY as QUOTA_READY } from './quota/ready'
import { READY as TIMELINE_READY } from './timeline/ready'

/** Slice 169 B1 (P16): the six lenses of the Agents screen, in tab order; the key switches to it. */
export const LENSES: readonly { id: BrainLens; label: string; key: '1' | '2' | '3' | '4' | '5' | '6' }[] = [
  { id: 'accounts', label: 'Accounts', key: '1' },
  { id: 'spaces', label: 'Spaces', key: '2' },
  { id: 'timeline', label: 'Timeline', key: '3' },
  { id: 'needs', label: 'Needs me', key: '4' },
  { id: 'quota', label: 'Quota', key: '5' },
  { id: 'map', label: 'Map', key: '6' }
]

/** The lenses drawn on the brain canvas. */
export const CANVAS_LENSES: readonly BrainLens[] = ['accounts', 'spaces']

/** P12: Accounts and Spaces are always ready; each other lens says so in its own `ready.ts`. */
const READINESS: Record<BrainLens, boolean> = { accounts: true, spaces: true, timeline: TIMELINE_READY, needs: NEEDS_READY, quota: QUOTA_READY, map: MAP_READY }

/** The ids of the lenses that are ready, in `LENSES` order. */
export function readyLenses(): BrainLens[] {
  return LENSES.filter((l) => READINESS[l.id]).map((l) => l.id)
}

/**
 * B1.4 (P10, decision 1958): the lens of the top-row digit `Digit1`-`Digit6` (by `code`, so AZERTY works), with Shift allowed and
 * Cmd, Ctrl and Alt not, when that lens is ready. The numpad (`Numpad1`) is not a lens key.
 */
export function lensForKey(event: { code: string; key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }, ready: readonly BrainLens[]): BrainLens | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null
  const lens = LENSES.find((l) => `Digit${l.key}` === event.code)
  return lens && ready.includes(lens.id) ? lens.id : null
}

/** B1.5: a place where a digit is text, not a key. */
export function isTypingTarget(el: Element | null): boolean {
  if (!el) return false
  const tag = el.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  return el.closest('[contenteditable]') !== null
}

/** B1.6 (P2): the remembered lens when it is ready, else Accounts. */
export function initialLens(saved: BrainLens | null, ready: readonly BrainLens[]): BrainLens {
  return saved !== null && ready.includes(saved) ? saved : 'accounts'
}

/** What every lens body receives (slices 170-173 fill the stubs). */
export interface LensProps {
  /** The Accounts model of `toBrainModel` (same sessions in every lens). */
  model: BrainModelInput
  summaries: SessionSummary[]
  accounts: Account[]
  profiles: Profile[]
  authByAccount: Record<AccountId, AccountStatus>
  spaces: Space[]
  chatFolder: string
  light: boolean
  /** Ticks every 15 s (BrainScreen's existing timer). */
  now: number
  /** Opens the 105b chat panel for this session. */
  onOpen(id: SessionId): void
  /** Leaves the screen and selects the session (`handlers.onOpenSession`). */
  onOpenSession(id: SessionId): void
}
