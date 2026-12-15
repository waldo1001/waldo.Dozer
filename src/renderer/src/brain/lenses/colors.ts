import type { Account, AccountId, SessionStateKind } from '../../../../shared/contracts'

/** Slice 169 B5 (P21): one colour per lobe hue slot (`LOBE_HUES` order), validated with the dataviz palette check; slots 7 and 8 clash for deutan readers, so every mark carries its label. */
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

/** The state colours of the lenses; `limit` shares amber with `waiting` (slice 170 draws it hatched). */
export const STATE_COLOR: Record<SessionStateKind | 'unknown', { dark: string; light: string }> = {
  working: { dark: '#35A37B', light: '#1F8A63' },
  waiting: { dark: '#C28418', light: '#A66A00' },
  limit: { dark: '#C28418', light: '#A66A00' },
  error: { dark: '#D4457A', light: '#B8326A' },
  idle: { dark: '#3A404D', light: '#C9CED8' },
  done: { dark: '#6B7280', light: '#9AA1AD' },
  interrupted: { dark: '#8A93A6', light: '#8A93A6' },
  unknown: { dark: '#4B5160', light: '#B5BBC6' }
}

/** Live accounts by `createdAt` then id, the order `toBrainModel` gives `LOBE_HUES`; the index wraps at 8. */
export function accountIndex(accounts: readonly Account[]): Map<AccountId, number> {
  const live = accounts.filter((a) => a.deletedAt === null)
  const sorted = [...live].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1))
  return new Map(sorted.map((a, i) => [a.id, i % ACCOUNT_COLOR.length]))
}

export function accountColor(accountId: AccountId, index: ReadonlyMap<AccountId, number>, light: boolean): string {
  return ACCOUNT_COLOR[index.get(accountId) ?? 0]![light ? 'light' : 'dark']
}
