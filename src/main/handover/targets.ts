import type { Account, AccountId, AccountProvider, HandoverTarget, Profile } from '../../shared/contracts'
import { providerOf } from '../../shared/provider'

/** Slice 186e (B8.8): which way a conversation may move between a Claude account and a local model account. */
export interface HandoverDirections {
  toLocal: boolean
  toClaude: boolean
}

/**
 * The result of M1 (`docs/SDK-FACTS.md`, "Handover between Claude and a local model", 2026-12-17: toLocal=PASS toClaude=PASS roundTrip=PASS):
 * a direction is `true` only when its leg passed. Deliberately not frozen: a test turns a direction off on this object to cover the refusal.
 */
export const HANDOVER_DIRECTIONS: HandoverDirections = { toLocal: true, toClaude: true }

/**
 * Slice 186e (B8.9): may a conversation of a `source` account go to a `target` account? Copilot only to Copilot, Codex never (decisions 639, 709),
 * Claude to Claude and local to local always, Claude to local and local to Claude when M1 passed that leg. Pure.
 */
export function handoverAllowed(source: AccountProvider, target: AccountProvider, directions: HandoverDirections = HANDOVER_DIRECTIONS): boolean {
  if (source === 'codex' || target === 'codex') return false
  if (source === 'copilot' || target === 'copilot') return source === target
  if (source === target) return true
  return source === 'claude' ? directions.toLocal : directions.toClaude
}

const byText = (a: string, b: string): number => a.localeCompare(b, 'en', { sensitivity: 'base' })

/**
 * Decision 90, B7: the profiles a session can continue on. One entry per live profile whose account is live, logged in and
 * not the session's own account, and of a provider `handoverAllowed` lets the source reach (default source Claude; slice 84a: Copilot to Copilot; decisions 639, 709: Codex never; slice 186e: local), sorted by account label, then profile name, then profile id. `~/.claude` is no account
 * (decision 65), so it can never be in the list. Pure.
 */
export function handoverTargets(profiles: Profile[], accounts: Account[], sourceAccountId: AccountId | null | undefined, source: AccountProvider = 'claude', directions: HandoverDirections = HANDOVER_DIRECTIONS): HandoverTarget[] {
  const live = new Map(accounts.filter((a) => a.deletedAt === null && a.lastAuthState === 'logged_in' && handoverAllowed(source, providerOf(a), directions)).map((a) => [a.id, a]))
  const entries: { profile: Profile; account: Account }[] = []
  for (const profile of profiles) {
    if (profile.deletedAt !== null || !profile.accountId || profile.accountId === sourceAccountId) continue
    const account = live.get(profile.accountId)
    if (account) entries.push({ profile, account })
  }
  entries.sort((a, b) => byText(a.account.label, b.account.label) || byText(a.profile.name, b.profile.name) || (a.profile.id < b.profile.id ? -1 : a.profile.id > b.profile.id ? 1 : 0))
  return entries.map(({ profile, account }) => ({ profileId: profile.id, accountId: account.id }))
}

/**
 * Slice 45c, B21: the accounts a chat can continue on. Live, logged in, not the chat's own account, of a provider `handoverAllowed` lets the source reach; by label, then id.
 * `~/.claude` is no account (decision 65). Pure.
 */
export function chatHandoverTargets(accounts: readonly Account[], sourceAccountId: AccountId | null | undefined, source: AccountProvider = 'claude', directions: HandoverDirections = HANDOVER_DIRECTIONS): AccountId[] {
  return accounts
    .filter((a) => a.deletedAt === null && a.lastAuthState === 'logged_in' && handoverAllowed(source, providerOf(a), directions) && a.id !== sourceAccountId)
    .sort((a, b) => byText(a.label, b.label) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((a) => a.id)
}
