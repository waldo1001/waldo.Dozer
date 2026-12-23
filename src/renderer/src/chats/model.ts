import { ASSISTANT_TITLE } from '../../../shared/assistant'
import { isChatPath } from '../../../shared/chat'
import type { Account, AccountId, AccountStatus, SessionSummary } from '../../../shared/contracts'
import { CODEX_TAG, COPILOT_TAG, LOCAL_TAG, isCodexAccount, isCopilotAccount, isLocalAccount } from '../../../shared/provider'
import { authStateOf } from '../shell/store'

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

/** B14, P18, P19. Live chats (Dozer, not done) newest activity first with no limit; Done ones (everything else in the chat folder) newest 50 with the total in `doneCount`. Slice 210c (B10.2): the Assistant's chats are left out; they show under the operator Dozer. `includeAssistant` is for a window that shows another Mac: there is no Operators section, so the Assistant chats of that Mac stay in the list (read-only, decision 1726). */
export function chatsOf(summaries: readonly SessionSummary[], chatFolder: string, includeAssistant = false): { live: SessionSummary[]; done: SessionSummary[]; doneCount: number } {
  const chats = summaries.filter((s) => isChatPath(s.projectPath, chatFolder) && (includeAssistant || s.assistant !== true))
  const isLive = (s: SessionSummary): boolean => s.origin === 'dozer' && s.status !== 'done'
  const live = chats.filter(isLive).sort(byActivity)
  const all = chats.filter((s) => !isLive(s)).sort(byActivity)
  return { live, done: all.slice(0, CHAT_DONE_LIMIT), doneCount: all.length }
}

const byLabel = (a: Pick<Account, 'label' | 'id'>, b: Pick<Account, 'label' | 'id'>): number => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

const liveAccounts = (accounts: readonly Account[]): Account[] => accounts.filter((a) => a.deletedAt === null).sort(byLabel)

/** Slice 74c (B12.1): every live account can start a chat (a Copilot account too; slice 70b kept it out until the Sessions spec). */
const chatAccounts = (accounts: readonly Account[]): Account[] => liveAccounts(accounts)

/** B13: the requested account when live, else the account of the newest chat (by `startedAt`) when live, else the first by label; null with no account. */
export function preselectAccount(accounts: readonly Account[], summaries: readonly SessionSummary[], chatFolder: string, requested?: AccountId): AccountId | null {
  const live = chatAccounts(accounts) // slice 68c (B12.1): a Codex account runs a chat, so it may be preselected, requested or remembered; slice 74c: so may a Copilot account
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
  /** Slice 66 (P11) kept as a field; slice 68c (B12.1): a Codex account can be chosen; slice 74c (B12.1): no account is disabled any more; the field stays for the dialogs. */
  disabled: boolean
}

/** B13, P16: the options of the account select; the login state is the live status, else the stored one (`NewSessionDialog` rule). */
export function dialogAccounts(accounts: readonly Account[], authByAccount: Record<AccountId, AccountStatus>): DialogAccount[] {
  return liveAccounts(accounts).map((a) => {
    if (isCopilotAccount(a)) return { id: a.id, text: `${a.label} · ${COPILOT_TAG}`, needsLogin: false, disabled: false }
    if (isLocalAccount(a)) return { id: a.id, text: `${a.label} · ${LOCAL_TAG}`, needsLogin: false, disabled: false } // slice 186c: no login at all
    if (isCodexAccount(a)) return { id: a.id, text: `${a.label} · ${CODEX_TAG}`, needsLogin: false, disabled: false }
    const needsLogin = authStateOf(a, authByAccount) === 'needs_login'
    return { id: a.id, text: needsLogin ? `${a.label} (needs login)` : a.label, needsLogin, disabled: false }
  })
}

/** The label of the account a chat runs on. */
export function chatAccountLabel(summary: Pick<SessionSummary, 'accountId'>, accounts: readonly Pick<Account, 'id' | 'label' | 'deletedAt'>[]): string {
  return accounts.find((a) => a.id === summary.accountId && a.deletedAt === null)?.label ?? 'Unknown account'
}

/** Slice 152e (E5): the Assistant's row reads `Dozer` (slice 210c) whatever its stored title; any other chat its title. */
export function chatRowTitle(summary: Pick<SessionSummary, 'title' | 'assistant'>): string {
  return summary.assistant === true ? ASSISTANT_TITLE : summary.title || 'Untitled'
}

/** B15, B19: `<account label> · Chat` (`· Assistant` for the Dozer Assistant), with ` · <extra>` when given (the reason in Needs me). */
export function chatRowSub(summary: Pick<SessionSummary, 'accountId' | 'assistant'>, accounts: readonly Pick<Account, 'id' | 'label' | 'deletedAt'>[], extra?: string): string {
  const base = `${chatAccountLabel(summary, accounts)} · ${summary.assistant === true ? 'Assistant' : 'Chat'}`
  return extra === undefined ? base : `${base} · ${extra}`
}
