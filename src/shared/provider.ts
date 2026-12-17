import type { Account, AccountProvider, SessionSummary } from './contracts'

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

export function isCopilotAccount(account: Pick<Account, 'provider'> | null | undefined): boolean {
  return providerOf(account) === 'copilot'
}

/** Slice 70 (P1, P6): the muted tag after the name of a Copilot account or a profile on one, and the texts main refuses with until the Sessions spec. */
export const COPILOT_TAG = 'Copilot'
export const COPILOT_SESSIONS_NOT_YET = 'Copilot sessions are not available yet.'
export const COPILOT_CHATS_NOT_YET = 'Copilot chats are not available yet.'

/** Slice 186 (B1): a local model account runs Claude Code against the user's own Anthropic-compatible server. */
export function isLocalAccount(account: Pick<Account, 'provider'> | null | undefined): boolean {
  return providerOf(account) === 'local'
}

/** The muted tag after the name of a local model account or a profile on one (decision 645). */
export const LOCAL_TAG = 'Local'

/** True for the two kinds of account whose sessions run the `claude` runtime: Claude and local model. */
export function runsClaudeCode(account: Pick<Account, 'provider'> | null | undefined): boolean {
  const provider = providerOf(account)
  return provider === 'claude' || provider === 'local'
}

/**
 * Slice 128b (FIX 2): a summary a host sends to another Mac says which agent runs it, because that Mac has no account for it. Claude stays
 * unmarked (absent means Claude), so nothing changes for a Claude session.
 */
export function withProvider(summary: SessionSummary, account: Pick<Account, 'provider'> | null | undefined): SessionSummary {
  const provider = providerOf(account)
  return provider === 'claude' ? summary : { ...summary, provider }
}
