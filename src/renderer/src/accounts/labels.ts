import type { Account, AccountId, AccountStatus, Profile, SessionSummary } from '../../../shared/contracts'
import { CODEX_TAG, COPILOT_TAG, LOCAL_TAG, isCodexAccount, isCopilotAccount, isLocalAccount } from '../../../shared/provider'
import { busyForAccount } from '../../../main/profiles/busy'
import { subscriptionLabel } from './summary'
import { authStateOf } from '../shell/store'
import { projectName } from '../overview/sessionTree'

/** The plan comes from the live status of a logged-in account; it is not stored. Null when unknown. */
function planOf(status: AccountStatus | null | undefined): string | null {
  return status?.state === 'logged_in' ? subscriptionLabel(status.subscriptionType) : null
}

/** The account a profile is attached to, when that account is live. */
export function accountOfProfile(profile: Pick<Profile, 'accountId'>, accounts: readonly Account[]): Account | undefined {
  return profile.accountId ? accounts.find((a) => a.id === profile.accountId && a.deletedAt === null) : undefined
}

/** The row text of the new-session dialog and Cmd+K (decision 62): "Profile · account label · plan"; a Codex account adds `Codex` after the label (decision 645), a Copilot account `Copilot` (slice 70b). */
export function profileRowLabel(profile: Pick<Profile, 'name'>, account: Pick<Account, 'label' | 'provider'> | undefined, status: AccountStatus | null | undefined): string {
  if (!account) return `${profile.name} · no account`
  return [profile.name, account.label, isCodexAccount(account) ? CODEX_TAG : isCopilotAccount(account) ? COPILOT_TAG : isLocalAccount(account) ? LOCAL_TAG : null, planOf(status)].filter((part): part is string => part !== null).join(' · ')
}

/** Second line of an account in the sidebar: the email (live, else the stored one) and the plan, when reported. */
export function accountMeta(account: Pick<Account, 'lastAccountEmail'>, status: AccountStatus | null | undefined): string {
  const email = status?.email ?? account.lastAccountEmail
  return [email, planOf(status)].filter((part): part is string => !!part).join(' · ')
}

/** Decision 18: accounts whose login is dead, for Needs me. */
export function loginAccountsOf(accounts: readonly Account[], authByAccount: Record<AccountId, AccountStatus>): Account[] {
  return accounts.filter((a) => a.deletedAt === null && authStateOf(a, authByAccount) === 'needs_login')
}

/**
 * The reasons main would refuse an account delete for, so the screen can say them before the user tries
 * (`src/main/profiles/delete.ts` stays the authority).
 */
export function accountDeleteBlockers(account: Pick<Account, 'id'>, profiles: readonly Profile[], summaries: readonly SessionSummary[]): string[] {
  const reasons: string[] = []
  const attached = profiles.filter((p) => p.deletedAt === null && p.accountId === account.id)
  if (attached.length > 0) {
    const many = attached.length > 1
    reasons.push(`${attached.map((p) => `"${p.name}"`).join(', ')} ${many ? 'use' : 'uses'} this account. Attach ${many ? 'them' : 'it'} to another account or delete ${many ? 'them' : 'it'} first.`)
  }
  const accountOfProfileId = (profileId: string): AccountId | null | undefined => profiles.find((p) => p.id === profileId)?.accountId
  const running = summaries.filter((s) => busyForAccount([s], account.id, accountOfProfileId)).length
  if (running > 0) reasons.push(`${running} ${running === 1 ? 'session of this account is' : 'sessions of this account are'} running. Stop ${running === 1 ? 'it' : 'them'} first.`)
  return reasons
}

/** What Cmd+K matches a session on, in weight order: title, project, profile, account label. */
export function sessionSearchFields(session: Pick<SessionSummary, 'title' | 'projectPath'>, profile: Pick<Profile, 'name'> | undefined, account: Pick<Account, 'label'> | undefined): string[] {
  return [session.title, projectName(session.projectPath), profile?.name ?? '', account?.label ?? '']
}

export const ACCOUNT_LABEL_MAX = 40

/** Mirror of the store's label rules (src/main/profiles/store.ts), for instant feedback. Null = fine. */
export function validateAccountLabel(label: string, accounts: readonly Account[], editingId: AccountId | null): string | null {
  const text = label.trim()
  if (text.length < 1 || text.length > ACCOUNT_LABEL_MAX) return `An account label needs 1 to ${ACCOUNT_LABEL_MAX} characters.`
  if (accounts.some((a) => a.deletedAt === null && a.id !== editingId && a.label.toLowerCase() === text.toLowerCase())) return `An account called "${text}" already exists.`
  return null
}

/** The account a session ran under: the one it recorded, else the one its profile uses now. */
export function accountOfSummary(summary: Pick<SessionSummary, 'accountId' | 'profileId'>, profiles: readonly Profile[], accounts: readonly Account[]): Account | undefined {
  const recorded = summary.accountId ? accounts.find((a) => a.id === summary.accountId && a.deletedAt === null) : undefined
  if (recorded) return recorded
  const profile = profiles.find((p) => p.id === summary.profileId)
  return profile ? accountOfProfile(profile, accounts) : undefined
}
