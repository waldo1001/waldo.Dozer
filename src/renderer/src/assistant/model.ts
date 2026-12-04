import type { Account, AccountId, AccountStatus, ArchiveHit, AssistantStatus, OpenAssistantRequest, OpenAssistantResult, SessionId, SessionSummary } from '../../../shared/contracts'
import { isCodexAccount, isCopilotAccount } from '../../../shared/provider'
import { dialogAccounts, type DialogAccount } from '../chats/model'
import type { DraftStore } from '../chat/drafts'

/** Slice 152e (E3 to E9): the pure rules of the Claunes Assistant's window; the components only wire them. */

/** E6: the composer placeholder of an Assistant chat. */
export const ASSISTANT_PLACEHOLDER = 'Ask about Claunes'
/** E6: the reason a chat of the Assistant of another Mac gives while the window shows that Mac. */
export const ASSISTANT_READ_ONLY = 'The Assistant of another Mac is read-only here.'
/** E4. */
export const ASSISTANT_DIALOG_TEXT = "Pick the Claude account the Assistant runs on. It uses that account's subscription. You can change it in Settings."
export const NO_CLAUDE_ACCOUNT = 'There is no Claude account yet. Add one first.'
/** E8. */
export const ASSISTANT_CARD_TEXT = "Answers questions about Claunes from its guide, and can start sessions and schedules for you after you allow each one. It runs on this account's subscription."
export const ASSISTANT_CARD_NOTE = 'A change applies to the next Assistant chat.'

/** The message of an error with the prefix of Electron's IPC taken off. */
export function assistantErrorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
}

/** E4, E8: the live Claude accounts (no Codex, no Copilot, no deleted one) by label; one that needs a login says so. */
export function assistantAccounts(accounts: readonly Account[], authByAccount: Record<AccountId, AccountStatus>): DialogAccount[] {
  return dialogAccounts(accounts.filter((a) => !isCodexAccount(a) && !isCopilotAccount(a)), authByAccount)
}

/** E4: the stored account when it is among the options, else the first; null with none. */
export function assistantPreselect(options: readonly DialogAccount[], stored: AccountId | null): AccountId | null {
  if (stored !== null && options.some((o) => o.id === stored)) return stored
  return options[0]?.id ?? null
}

export type AssistantOpening = 'select' | 'start' | 'dialog'

/** E3: an open chat is selected; else a stored account that needs no login starts one; else the dialog asks. */
export function assistantOpening(status: AssistantStatus, accounts: readonly Account[], authByAccount: Record<AccountId, AccountStatus>): AssistantOpening {
  if (status.openId !== null) return 'select'
  const stored = assistantAccounts(accounts, authByAccount).find((o) => o.id === status.accountId)
  return stored !== undefined && !stored.needsLogin ? 'start' : 'dialog'
}

/** E6: `<account label> · Assistant`. */
export const assistantSub = (accountLabel: string): string => `${accountLabel} · Assistant`

/** E7: whether the archive hit is an Assistant chat; the hit has no marker, the list of sessions has. */
export function isAssistantHit(hit: Pick<ArchiveHit, 'sessionId'>, summaries: readonly Pick<SessionSummary, 'id' | 'assistant'>[]): boolean {
  return summaries.find((s) => s.id === hit.sessionId)?.assistant === true
}

/** E3.2, P33: the question goes into the message box only when it was not sent and the box holds nothing yet; null otherwise. */
export function questionDraft(firstMessage: string | undefined, sent: boolean, existing: string): string | null {
  return firstMessage !== undefined && !sent && existing.trim() === '' ? firstMessage : null
}

/** E9: the version line; null (no banner) while the current version is unknown. */
export function bannerText(current: string): string | null {
  return current === '' ? null : `Claunes was updated to ${current}.`
}

/** E9, P22. */
export const bannerQuestion = (previous: string | null): string => (previous === null || previous === '' ? 'What is new?' : `What is new since ${previous}?`)

export interface OpenFlowDeps {
  sessions: { assistantStatus(): Promise<AssistantStatus>; openAssistant(request: OpenAssistantRequest): Promise<OpenAssistantResult> }
  accounts: readonly Account[]
  authByAccount: Record<AccountId, AccountStatus>
  drafts: Pick<DraftStore, 'get' | 'setText'>
  select(id: SessionId): void
  /** The dialog of E4; `error` is the text of a failed call. */
  showDialog(request: { firstMessage: string | undefined; storedAccountId: AccountId | null; error?: string }): void
}

/** E3.2: selects the chat the main process opened and, when the question was not sent, puts it in the chat's message box. */
export function finishOpen(deps: Pick<OpenFlowDeps, 'drafts' | 'select'>, result: OpenAssistantResult, firstMessage: string | undefined): void {
  const id = result.summary.id
  deps.select(id)
  const text = questionDraft(firstMessage, result.sent, deps.drafts.get(id).text)
  if (text !== null) deps.drafts.setText(id, text)
}

const request = (firstMessage: string | undefined): OpenAssistantRequest => (firstMessage === undefined ? {} : { firstMessage })

/** E3: what the icon and the banner do. Never throws: an error opens the dialog with its text. */
export async function openAssistantFlow(deps: OpenFlowDeps, firstMessage?: string): Promise<void> {
  let stored: AccountId | null = null
  try {
    const status = await deps.sessions.assistantStatus()
    stored = status.accountId
    const how = assistantOpening(status, deps.accounts, deps.authByAccount)
    if (how === 'dialog') {
      deps.showDialog({ firstMessage, storedAccountId: stored })
      return
    }
    finishOpen(deps, await deps.sessions.openAssistant(request(firstMessage)), firstMessage)
  } catch (e) {
    deps.showDialog({ firstMessage, storedAccountId: stored, error: assistantErrorText(e) })
  }
}
