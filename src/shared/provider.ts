import type { Account, AccountProvider } from './contracts'

/** Slice 66 (decisions 626, 645): an account with no `provider` is a Claude account, so stored accounts need no migration. */
export function providerOf(account: Pick<Account, 'provider'> | null | undefined): AccountProvider {
  return account?.provider ?? 'claude'
}

export function isCodexAccount(account: Pick<Account, 'provider'> | null | undefined): boolean {
  return providerOf(account) === 'codex'
}

/** The muted tag after the name of a Codex account or a profile on one. */
export const CODEX_TAG = 'Codex'
/** Main refuses with these texts and the window shows them (decision 655, 664); neither writes the text itself. */
export const CODEX_SESSIONS_NOT_YET = 'Codex sessions are not available yet.'
export const CODEX_CHATS_NOT_YET = 'Codex chats are not available yet.'
