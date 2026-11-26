import type { Account, AccountProvider, AccountStatus, CodexMode, CopilotMode, NewProfile, Profile } from '../../../shared/contracts'
import { COPILOT_TAG, isCodexAccount, isCopilotAccount } from '../../../shared/provider'
import type { ProfileFormValues } from '../profiles/validation'
import { profileRowLabel } from './labels'

/** Slice 66b: what the window does differently for a Codex account, as pure functions (renderer tests are tests of pure functions). */

/** B9.3: the Type choices of the Add account sheet and the inline add of the profile form; Claude first. */
export const PROVIDER_CHOICES: readonly { value: AccountProvider; text: string }[] = [
  { value: 'claude', text: 'Claude' },
  { value: 'codex', text: 'Codex (ChatGPT)' },
  { value: 'copilot', text: 'GitHub Copilot' }
]

export const CODEX_TYPE_HINT = 'A ChatGPT login for Codex. It gets its own folder; your ChatGPT app is not touched.'

/** Slice 70b, B9.2: under the radio group while GitHub Copilot is selected. */
export const COPILOT_TYPE_HINT = 'A GitHub login for Copilot. It gets its own folder; your own Copilot CLI and gh login are not touched.'

export type AccountCardKind = 'login' | 'usage' | 'nesting' | 'always' | 'folder' | 'extensions' | 'profiles' | 'delete'

/** B11.2, P3: a Codex account shows only what works today (slice 76b: its Usage card too; slice 81b: a Copilot account's too); a Claude account keeps its cards in today's order. Slice 100 (B8, P9): every provider has a Nested sessions card right after Usage. Slice 111 (B12): a Claude account has an Always allowed tools card right after it. */
export function accountCards(account: Pick<Account, 'provider'>): AccountCardKind[] {
  if (isCodexAccount(account)) return ['login', 'usage', 'nesting', 'folder', 'profiles', 'delete']
  return isCopilotAccount(account) ? ['login', 'usage', 'nesting', 'folder', 'profiles', 'delete'] : ['login', 'usage', 'nesting', 'always', 'folder', 'extensions', 'profiles', 'delete']
}

/** B11.1: the line under the label of the account screen. */
export function accountSubtitle(account: Pick<Account, 'provider'>): string {
  if (isCopilotAccount(account)) return 'Account · one GitHub login for Copilot, shared by the profiles that use it'
  return isCodexAccount(account) ? 'Account · one ChatGPT login for Codex, shared by the profiles that use it' : 'Account · one Claude login, shared by the profiles that use it'
}

/** B11.3: the row label and the note of the Folder card. The Claude note is the text the screen always had. */
export function folderCard(account: Pick<Account, 'provider'>): { label: string; note: string } {
  if (isCopilotAccount(account)) return { label: 'Copilot folder', note: 'Holds the login and the history Copilot writes. Claunes writes nothing into it.' }
  if (isCodexAccount(account)) return { label: 'Codex folder', note: 'Holds the login, the history and the pictures Codex writes. Claunes writes nothing into it.' }
  return {
    label: 'Config folder',
    note: 'Holds the login, the transcripts and the plugins you install here (written by claude). MCP servers you add are kept beside it, in a file only you can read. Skills and settings come from ~/.claude per profile.'
  }
}

/** B13.3: an account in a dropdown. */
export function accountOptionText(account: Pick<Account, 'label' | 'provider'>): string {
  if (isCopilotAccount(account)) return `${account.label} · ${COPILOT_TAG}`
  return isCodexAccount(account) ? `${account.label} · Codex` : account.label
}

export type HiddenProfileField = 'telemetryEnabled' | 'chromeEnabled' | 'browserEnabled' | 'defaultModel' | 'defaultPermissionMode'

/** Slice 68c (B12.6; slice 74c, B12.6: Copilot too): the fields of the profile form a Codex or Copilot account has no use for; the model, effort and mode fields show the provider's own choices. */
export function hiddenProfileFields(provider: AccountProvider): readonly HiddenProfileField[] {
  return provider === 'codex' || provider === 'copilot' ? ['telemetryEnabled', 'chromeEnabled', 'browserEnabled'] : []
}

/** B13.4: the note under the Account dropdown when an edit moves the profile to the other provider (main resets, B2). */
export function providerMoveNote(saved: AccountProvider, selected: AccountProvider, editing: boolean): string | null {
  if (!editing || saved === selected) return null
  return `Default model and mode were reset: this account uses ${selected === 'codex' ? 'Codex' : selected === 'copilot' ? 'Copilot' : 'Claude'}.`
}

/** B12.3: the option of a profile in the New session dialog. Slice 68c (B12.1): a profile on a Codex account can be chosen too; slice 74c (B12.1): so can one on a Copilot account. Main reports a login that is gone when the first message runs. */
export function sessionOption(profile: Pick<Profile, 'name'>, account: Account | undefined, status: AccountStatus | null | undefined): { text: string; disabled: boolean } {
  const ownLogin = isCodexAccount(account) || isCopilotAccount(account) // no Claude login to wait for
  const needsLogin = !ownLogin && account !== undefined && (status?.state ?? account.lastAuthState) === 'needs_login'
  return { text: `${profileRowLabel(profile, account, status)}${needsLogin ? ' (needs login)' : ''}`, disabled: false }
}

/** Slice 68c (B12.6): what the profile form holds for a Codex account, beside `ProfileFormValues` (whose `defaultModel` is the Codex model there). */
export interface CodexDefaults {
  /** null = the model's default. */
  defaultEffort: string | null
  defaultCodexMode: CodexMode
}

export const BLANK_CODEX_DEFAULTS: CodexDefaults = { defaultEffort: null, defaultCodexMode: 'workspace' }

/** Slice 74c (B12.6): what the profile form holds for a Copilot account beside `ProfileFormValues` (whose `defaultModel` is the Copilot model there). */
export interface CopilotDefaults {
  /** null = the model's default. */
  defaultEffort: string | null
  defaultCopilotMode: CopilotMode
}

export const BLANK_COPILOT_DEFAULTS: CopilotDefaults = { defaultEffort: null, defaultCopilotMode: 'ask' }

/**
 * Slice 68c, decision 698: a model name of one provider means nothing to the other, so when the selected account changes provider the model,
 * the Claude mode, the effort and the Codex and Copilot modes start again (slice 74c). The same provider (another account of it) keeps everything.
 */
export function resetForProviderChange(
  from: AccountProvider,
  to: AccountProvider,
  values: ProfileFormValues,
  codex: CodexDefaults,
  copilot: CopilotDefaults = BLANK_COPILOT_DEFAULTS
): { values: ProfileFormValues; codex: CodexDefaults; copilot: CopilotDefaults } {
  if (from === to) return { values, codex, copilot }
  return { values: { ...values, defaultModel: '', defaultPermissionMode: 'default' }, codex: { ...BLANK_CODEX_DEFAULTS }, copilot: { ...BLANK_COPILOT_DEFAULTS } }
}

/**
 * Slice 68c FIX 1: the model list of the profile form is the list of the account selected in it (`chatModels` answers a Codex account with its
 * Codex list and a Claude account with its cache or the fallback). The saved profile is asked only while no account is selected: its saved
 * account may be the other provider after an edit.
 */
export function formModelsRequest(accountId: string | null, editingId: string | null): { profileId: string | null; chatAccountId: string | null } {
  if (accountId !== null && accountId !== '') return { profileId: null, chatAccountId: accountId }
  return { profileId: editingId, chatAccountId: null }
}

/** The body the profile form sends: today's values as they are (slice 68c: a Codex account also sends its effort and mode; slice 74c: so does a Copilot account). */
export function profileSaveBody(values: ProfileFormValues, codex?: CodexDefaults, provider: AccountProvider = 'claude', copilot: CopilotDefaults = BLANK_COPILOT_DEFAULTS): NewProfile {
  const body: NewProfile = {
    name: values.name.trim(),
    color: values.color,
    icon: values.icon,
    accountId: values.accountId,
    sharedItems: values.sharedItems,
    mcpServerNames: values.mcpServerNames,
    telemetryEnabled: values.telemetryEnabled,
    chromeEnabled: values.chromeEnabled,
    browserEnabled: values.browserEnabled,
    defaultModel: values.defaultModel.trim() === '' ? null : values.defaultModel.trim(),
    defaultPermissionMode: values.defaultPermissionMode
  }
  // Slice 74c (B12.6, decision 938): a Copilot profile stores its model, effort and mode; the Claude mode stays 'default'.
  if (provider === 'copilot') return { ...body, defaultPermissionMode: 'default', defaultEffort: copilot.defaultEffort, defaultCopilotMode: copilot.defaultCopilotMode }
  // Slice 68c: only a profile on a Codex account sends the Codex defaults; main clears them when a profile moves back to Claude.
  return codex === undefined ? body : { ...body, defaultEffort: codex.defaultEffort, defaultCodexMode: codex.defaultCodexMode }
}
