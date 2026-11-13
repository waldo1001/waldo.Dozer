import type { Account, AccountProvider, AccountStatus, NewProfile, Profile } from '../../../shared/contracts'
import { isCodexAccount } from '../../../shared/provider'
import type { ProfileFormValues } from '../profiles/validation'
import { profileRowLabel } from './labels'

/** Slice 66b: what the window does differently for a Codex account, as pure functions (renderer tests are tests of pure functions). */

/** B9.3: the Type choices of the Add account sheet and the inline add of the profile form; Claude first. */
export const PROVIDER_CHOICES: readonly { value: AccountProvider; text: string }[] = [
  { value: 'claude', text: 'Claude' },
  { value: 'codex', text: 'Codex (ChatGPT)' }
]

export const CODEX_TYPE_HINT = 'A ChatGPT login for Codex. It gets its own folder; your ChatGPT app is not touched.'

export type AccountCardKind = 'login' | 'usage' | 'folder' | 'extensions' | 'profiles' | 'delete'

/** B11.2, P3: a Codex account shows only what works today; a Claude account keeps its six cards in today's order. */
export function accountCards(account: Pick<Account, 'provider'>): AccountCardKind[] {
  return isCodexAccount(account) ? ['login', 'folder', 'profiles', 'delete'] : ['login', 'usage', 'folder', 'extensions', 'profiles', 'delete']
}

/** B11.1: the line under the label of the account screen. */
export function accountSubtitle(account: Pick<Account, 'provider'>): string {
  return isCodexAccount(account) ? 'Account · one ChatGPT login for Codex, shared by the profiles that use it' : 'Account · one Claude login, shared by the profiles that use it'
}

/** B11.3: the row label and the note of the Folder card. The Claude note is the text the screen always had. */
export function folderCard(account: Pick<Account, 'provider'>): { label: string; note: string } {
  if (isCodexAccount(account)) return { label: 'Codex folder', note: 'Holds the login, the history and the pictures Codex writes. Claunes writes nothing into it.' }
  return {
    label: 'Config folder',
    note: 'Holds the login, the transcripts and the plugins you install here (written by claude). MCP servers you add are kept beside it, in a file only you can read. Skills and settings come from ~/.claude per profile.'
  }
}

/** B13.3: an account in a dropdown. */
export function accountOptionText(account: Pick<Account, 'label' | 'provider'>): string {
  return isCodexAccount(account) ? `${account.label} · Codex` : account.label
}

export type HiddenProfileField = 'telemetryEnabled' | 'chromeEnabled' | 'defaultModel' | 'defaultPermissionMode'

/** B13.2, P4: the fields of the profile form a Codex account has no use for yet. */
export function hiddenProfileFields(provider: AccountProvider): readonly HiddenProfileField[] {
  return provider === 'codex' ? ['telemetryEnabled', 'chromeEnabled', 'defaultModel', 'defaultPermissionMode'] : []
}

/** B13.4: the note under the Account dropdown when an edit moves the profile to the other provider (main resets, B2). */
export function providerMoveNote(saved: AccountProvider, selected: AccountProvider, editing: boolean): string | null {
  if (!editing || saved === selected) return null
  return `Default model and mode were reset: this account uses ${selected === 'codex' ? 'Codex' : 'Claude'}.`
}

/** B12.3, P2: the option of a profile in the New session dialog; a profile on a Codex account is listed and cannot be chosen. */
export function sessionOption(profile: Pick<Profile, 'name'>, account: Account | undefined, status: AccountStatus | null | undefined): { text: string; disabled: boolean } {
  const codex = isCodexAccount(account)
  const needsLogin = !codex && account !== undefined && (status?.state ?? account.lastAuthState) === 'needs_login'
  return { text: `${profileRowLabel(profile, account, status)}${needsLogin ? ' (needs login)' : ''}`, disabled: codex }
}

/** The body the profile form sends: today's values as they are. Main (B2) resets the model and the mode of a profile on a Codex account. */
export function profileSaveBody(values: ProfileFormValues): NewProfile {
  return {
    name: values.name.trim(),
    color: values.color,
    icon: values.icon,
    accountId: values.accountId,
    sharedItems: values.sharedItems,
    mcpServerNames: values.mcpServerNames,
    telemetryEnabled: values.telemetryEnabled,
    chromeEnabled: values.chromeEnabled,
    defaultModel: values.defaultModel.trim() === '' ? null : values.defaultModel.trim(),
    defaultPermissionMode: values.defaultPermissionMode
  }
}
