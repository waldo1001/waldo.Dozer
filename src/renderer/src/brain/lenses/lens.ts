import type { Account, AccountId, AccountStatus, AppSettings, BrainLens, Profile, SessionId, SessionSummary, Space } from '../../../../shared/contracts'
import type { Palette } from '../../../../shared/themes'
import type { BrainModelInput } from '../model'
import { READY as LINES_READY } from './lines/ready'
import { READY as MAP_READY } from './map/ready'
import { READY as NEEDS_READY } from './needs/ready'
import { READY as PLANETS_READY } from './planets/ready'
import { READY as QUOTA_READY } from './quota/ready'
import { READY as TIMELINE_READY } from './timeline/ready'

/** Slice 169 B1 (P16), slice 176 B5 (P13): the lenses of the Agents screen, in tab order. A digit key takes the n-th tab that shows (P5). */
export const LENSES: readonly { id: BrainLens; label: string }[] = [
  { id: 'lines', label: 'Lines' },
  { id: 'planets', label: 'Planets' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'spaces', label: 'Spaces' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'needs', label: 'Needs me' },
  { id: 'quota', label: 'Quota' },
  { id: 'map', label: 'Map' }
]

/** P11, B5: a tab shows when its own `ready.ts` says so; Accounts and Spaces show only until Planets is ready (they become its two groupings). */
const READINESS: Record<BrainLens, boolean> = {
  lines: LINES_READY,
  planets: PLANETS_READY,
  accounts: !PLANETS_READY,
  spaces: !PLANETS_READY,
  timeline: TIMELINE_READY,
  needs: NEEDS_READY,
  quota: QUOTA_READY,
  map: MAP_READY
}

/** The ids of the lenses that are ready, in `LENSES` order. */
export function readyLenses(): BrainLens[] {
  return LENSES.filter((l) => READINESS[l.id]).map((l) => l.id)
}

/**
 * B1.4 (decision 1958, P5): the lens of the top-row digit `Digit1`-`Digit9` (by `code`, so AZERTY works): the n-th ready tab. Shift is allowed;
 * Cmd, Ctrl and Alt are not. The numpad (`Numpad1`) is not a lens key.
 */
export function lensForKey(event: { code: string; key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }, ready: readonly BrainLens[]): BrainLens | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null
  const digit = /^Digit([1-9])$/.exec(event.code)
  return digit ? (ready[Number(digit[1]) - 1] ?? null) : null
}

/** B1.5: a place where a digit is text, not a key. */
export function isTypingTarget(el: Element | null): boolean {
  if (!el) return false
  const tag = el.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  return el.closest('[contenteditable]') !== null
}

/**
 * B5 (P8): the tab to open on. Without a saved `agentsTab`, a saved Accounts means Lines. A tab that is ready opens; one that is not:
 * Accounts or Spaces become Planets once it is ready, anything else the first ready tab.
 */
export function initialLens(saved: Pick<AppSettings, 'agentsTab' | 'brainLens'>, ready: readonly BrainLens[]): BrainLens {
  const wanted: BrainLens = saved.agentsTab ?? (saved.brainLens === 'accounts' ? 'lines' : saved.brainLens)
  if (ready.includes(wanted)) return wanted
  if ((wanted === 'accounts' || wanted === 'spaces') && ready.includes('planets')) return 'planets'
  return ready[0] ?? 'accounts'
}

/**
 * B5: the setting a tab choice is saved in. Once Lines or Planets exists the choice goes to `agentsTab` (always, so a later choice never leaves
 * a stale one behind); before that it goes to `brainLens` as it always did and `agentsTab` stays null.
 */
export function tabChange(next: BrainLens, ready: readonly BrainLens[]): Pick<AppSettings, 'agentsTab'> | Pick<AppSettings, 'brainLens'> {
  return ready.includes('lines') || ready.includes('planets') ? { agentsTab: next } : { brainLens: next as AppSettings['brainLens'] }
}

/** B5 (P10): how the Planets group their sessions on opening: the remembered grouping, else by space when the saved tab was Spaces. */
export function initialGroup(saved: Pick<AppSettings, 'planetsGroup' | 'agentsTab' | 'brainLens'>): 'account' | 'space' {
  return saved.planetsGroup ?? ((saved.agentsTab ?? saved.brainLens) === 'spaces' ? 'space' : 'account')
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
  /** Slice 176 B1: the theme's palette: its `agents` colours colour the lenses. */
  palette: Palette
  /** Slice 176 B5: "Needs me only" is on; it shows for Lines, Planets, Accounts and Spaces. */
  needsOnly: boolean
  /** Slice 176 B5: the header's slot for a tab's own controls (`HeaderTools` draws into it); null in tests. */
  toolsEl: HTMLElement | null
  /** Slice 176 B5 (P10): how the Planets group their sessions. */
  planetsGroup: 'account' | 'space'
  /** Slice 178 B7 (P10): the Planets' own grouping switch writes the choice through this; absent (static tests) = the buttons do nothing. */
  onChooseGroup?(group: 'account' | 'space'): void
  /** Slice 176 B5: 3D or 2D, and the choice of it. */
  is3d: boolean
  onChooseView(is3d: boolean): void
  /** Slice 178 B3: the chat panel of a session is open; the Planets stop turning in 3D while it is. */
  chatOpen?: boolean
  /** Slice 176: `sparkKey`s whose wait is active. */
  waiting: ReadonlySet<string>
  /** Ticks every 15 s (BrainScreen's existing timer). */
  now: number
  /** Opens the 105b chat panel for this session. */
  onOpen(id: SessionId): void
  /** Leaves the screen and selects the session (`handlers.onOpenSession`). */
  onOpenSession(id: SessionId): void
}
