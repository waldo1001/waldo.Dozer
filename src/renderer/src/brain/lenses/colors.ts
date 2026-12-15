import type { Account, AccountId, SessionStateKind } from '../../../../shared/contracts'
import { mix } from '../../../../shared/themeContrast'
import type { Palette } from '../../../../shared/themes'

/** Slice 169 B5 (P21): one colour per lobe hue slot (`LOBE_HUES` order), kept for the old Spaces canvas only (slice 178 deletes it); validated with the dataviz palette check; slots 7 and 8 clash for deutan readers, so every mark carries its label. */
export const ACCOUNT_COLOR: readonly { dark: string; light: string }[] = [
  { dark: '#5283E0', light: '#305EB7' },
  { dark: '#C65B93', light: '#9E366F' },
  { dark: '#729513', light: '#536F02' },
  { dark: '#0892C4', light: '#076C92' },
  { dark: '#C9690C', light: '#964D09' },
  { dark: '#956ED2', light: '#724AAB' },
  { dark: '#019F68', light: '#0B764D' },
  { dark: '#D15B5C', light: '#A8353A' }
]

/**
 * Slice 176 B2 (P7): the state colours of the lenses, from the theme, as `#rrggbb` (the Map computes its text ink from them). Waiting is the
 * needs fill, so amber is for what waits on you; out of usage is `muted` (the Timeline stripes it); the quiet greys are mixes on `bg`.
 */
export function stateColors(palette: Palette): Record<SessionStateKind | 'unknown', string> {
  const grey = (share: number): string => mix(palette.muted, share, palette.bg)
  return {
    working: palette.ok,
    waiting: palette.agents.needsFill,
    limit: palette.muted,
    error: palette.failed,
    idle: grey(0.35),
    done: grey(0.6),
    interrupted: grey(0.7),
    unknown: palette.muted
  }
}

/** Live accounts by `createdAt` then id, the order `toBrainModel` gives `LOBE_HUES`; the index wraps at 8. */
export function accountIndex(accounts: readonly Account[]): Map<AccountId, number> {
  const live = accounts.filter((a) => a.deletedAt === null)
  const sorted = [...live].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1))
  return new Map(sorted.map((a, i) => [a.id, i % ACCOUNT_COLOR.length]))
}

/** Slice 176 B2: the slot of the account in the theme's account colours. */
export function accountColor(accountId: AccountId, index: ReadonlyMap<AccountId, number>, palette: Palette): string {
  return palette.agents.accounts[index.get(accountId) ?? 0]!
}
