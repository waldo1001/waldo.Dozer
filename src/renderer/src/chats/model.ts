import { isChatPath } from '../../../shared/chat'
import type { Account, AccountId, AccountStatus, Profile, SessionSummary } from '../../../shared/contracts'
import { CODEX_TAG, COPILOT_TAG, isCodexAccount, isCopilotAccount } from '../../../shared/provider'
import { authStateOf, type SessionFilter } from '../shell/store'
import { sessionAccountId } from '../spaces/sessionFilter'

/** Slice 45b (B13, B14, B19): pure rules of the Chats section and the New chat dialog; the components only wire them. */

/** The Done group of the Chats section shows this many; the rest is reached through the Archive. */
export const CHAT_DONE_LIMIT = 50

/** The later of start and end: what "newest activity" means for ordering. */
function activityOf(s: Pick<SessionSummary, 'startedAt' | 'endedAt'>): string {
  return s.endedAt !== null && s.endedAt > s.startedAt ? s.endedAt : s.startedAt
}

function byActivity(a: SessionSummary, b: SessionSummary): number {
  const x = activityOf(a)
  const y = activityOf(b)
  if (x !== y) return x < y ? 1 : -1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * B14, P18, P19. Live chats (Claunes, not done) newest activity first with no limit; Done ones (everything else in the chat folder)
 * newest 50 with the total in `doneCount`. An account filter keeps that account's live chats and no Done group (P28); a profile
 * filter shows nothing, because a chat has no profile.
 */
export function chatsOf(
  summaries: readonly SessionSummary[],
  chatFolder: string,
  filter: SessionFilter | null,
  profiles: readonly Pick<Profile, 'id' | 'accountId'>[]
): { live: SessionSummary[]; done: SessionSummary[]; doneCount: number } {
  if (filter?.kind === 'profile') return { live: [], done: [], doneCount: 0 }
  const chats = summaries.filter((s) => isChatPath(s.projectPath, chatFolder))
  const isLive = (s: SessionSummary): boolean => s.origin === 'claunes' && s.status !== 'done'
  const live = chats
    .filter(isLive)
    .filter((s) => filter === null || sessionAccountId(s, profiles) === filter.accountId)
    .sort(byActivity)
  if (filter !== null) return { live, done: [], doneCount: 0 }
  const all = chats.filter((s) => !isLive(s)).sort(byActivity)
  return { live, done: all.slice(0, CHAT_DONE_LIMIT), doneCount: all.length }
}

const byLabel = (a: Pick<Account, 'label' | 'id'>, b: Pick<Account, 'label' | 'id'>): number => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

const liveAccounts = (accounts: readonly Account[]): Account[] => accounts.filter((a) => a.deletedAt === null).sort(byLabel)

/** Slice 70b (B12.4): the accounts a chat can start on; a Copilot account has no chats until the Sessions spec. */
const chatAccounts = (accounts: readonly Account[]): Account[] => liveAccounts(accounts).filter((a) => !isCopilotAccount(a))

/** B13: the requested account when live, else the account of the newest chat (by `startedAt`) when live, else the first by label; null with no account. */
export function preselectAccount(accounts: readonly Account[], summaries: readonly SessionSummary[], chatFolder: string, requested?: AccountId): AccountId | null {
  const live = chatAccounts(accounts) // slice 70b: never a Copilot account; slice 68c (B12.1): a Codex account runs a chat now, so it may be preselected, requested or remembered
  if (requested !== undefined && live.some((a) => a.id === requested)) return requested
  const newest = summaries
    .filter((s) => isChatPath(s.projectPath, chatFolder))
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : a.id < b.id ? -1 : 1))[0]
  const recent = newest?.accountId
  if (typeof recent === 'string' && live.some((a) => a.id === recent)) return recent
  return live[0]?.id ?? null
}

export interface DialogAccount {
  id: AccountId
  text: string
  needsLogin: boolean
  /** Slice 66 (P11) kept as a field; slice 68c (B12.1): a Codex account can be chosen; slice 70b (B12.4): true for a Copilot account, which has no chats yet. */
  disabled: boolean
}

/** B13, P16: the options of the account select; the login state is the live status, else the stored one (`NewSessionDialog` rule). */
export function dialogAccounts(accounts: readonly Account[], authByAccount: Record<AccountId, AccountStatus>): DialogAccount[] {
  return liveAccounts(accounts).map((a) => {
    if (isCopilotAccount(a)) return { id: a.id, text: `${a.label} · ${COPILOT_TAG}`, needsLogin: false, disabled: true }
    if (isCodexAccount(a)) return { id: a.id, text: `${a.label} · ${CODEX_TAG}`, needsLogin: false, disabled: false }
    const needsLogin = authStateOf(a, authByAccount) === 'needs_login'
    return { id: a.id, text: needsLogin ? `${a.label} (needs login)` : a.label, needsLogin, disabled: false }
  })
}

/** The label of the account a chat runs on. */
export function chatAccountLabel(summary: Pick<SessionSummary, 'accountId'>, accounts: readonly Pick<Account, 'id' | 'label' | 'deletedAt'>[]): string {
  return accounts.find((a) => a.id === summary.accountId && a.deletedAt === null)?.label ?? 'Unknown account'
}

/** B15, B19: `<account label> · Chat`, with ` · <extra>` when given (the reason in Needs me). */
export function chatRowSub(summary: Pick<SessionSummary, 'accountId'>, accounts: readonly Pick<Account, 'id' | 'label' | 'deletedAt'>[], extra?: string): string {
  const base = `${chatAccountLabel(summary, accounts)} · Chat`
  return extra === undefined ? base : `${base} · ${extra}`
}

/** B14: the note under the section head when it has no row. */
export function chatsNote(filter: SessionFilter | null, accounts: readonly Pick<Account, 'id' | 'label'>[]): string {
  if (filter === null) return 'No chats yet.'
  if (filter.kind === 'profile') return 'No chats for a profile filter.'
  const label = accounts.find((a) => a.id === filter.accountId)?.label ?? 'an unknown account'
  return `No chats on ${label}.`
}
