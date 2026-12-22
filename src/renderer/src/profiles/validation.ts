import { PERMISSION_MODES, SHARED_ITEMS, type Account, type AccountProvider, type BrowserMode, type McpServerOption, type PermissionMode, type Profile, type ProfileId, type SharedItem } from '../../../shared/contracts'

/** Mirror of the ProfileStore rules (src/main/profiles/store.ts), for instant feedback. Main still decides. */
export interface ProfileFormValues {
  name: string
  color: string
  icon: string
  /** Decision 62: the account every session of the profile runs under. Required. */
  accountId: string | null
  sharedItems: SharedItem[]
  /** Decision 63: user-scope MCP servers (by name) passed to each session. */
  mcpServerNames: string[]
  telemetryEnabled: boolean
  /** Slice 63: sessions of the profile start with --chrome. */
  chromeEnabled: boolean
  /** Slice 155 (P1): the built-in browser of the profile: No, Standard (the default) or Dark Mode. */
  browserMode: BrowserMode
  defaultModel: string
  defaultPermissionMode: PermissionMode
  /** Slice 186c (B11.1, P8): the Dozer guide and the session link tools. Absent = on. */
  dozerTools?: boolean
  /** Slice 201: Local model accounts only: sessions in Auto run what Auto cannot check without a card. Absent = off. */
  autoWithoutAsking?: boolean
}

export type ProfileFormErrors = Partial<Record<'name' | 'color' | 'icon' | 'accountId' | 'defaultPermissionMode', string>>

/** The colors the form offers; a new profile starts with the first one. */
export const SWATCHES = ['#d97757', '#c96442', '#b08a3e', '#5b8c5a', '#3f8f8b', '#4f7cac', '#7a6bb0', '#a8577e']

/** Decision 9: a new profile shares everything from `~/.claude`; items are switched off one by one. */
export const DEFAULT_SHARED_ITEMS: SharedItem[] = [...SHARED_ITEMS]

/**
 * The empty form: all six items shared (decision 9), no MCP servers, telemetry as configured, Claude Code's own model and mode.
 * Slice 186c (B11.2, P3, P8, P9): on a local model account it starts lean: nothing shared, no MCP servers, the browser off, Dozer tools off.
 */
export function blankProfileValues(accountId: string | null, provider: AccountProvider = 'claude'): ProfileFormValues {
  if (provider === 'local') return { ...blankProfileValues(accountId), sharedItems: [], browserMode: 'no', dozerTools: false, autoWithoutAsking: false }
  return { name: '', color: SWATCHES[0]!, icon: '', accountId, sharedItems: [...DEFAULT_SHARED_ITEMS], mcpServerNames: [], telemetryEnabled: true, chromeEnabled: false, browserMode: 'standard', defaultModel: '', defaultPermissionMode: 'default', dozerTools: true }
}

/** Slice 155 (B6.1): the hint under the Built-in browser choice. */
export const BROWSER_HINT =
  "Standard gives sessions of this profile a browser of their own inside Dozer, with this profile's website logins. Dark Mode does the same and shows pages dark; a page that is already open changes at once, without reloading. No turns the browser off. A change between No and the others takes effect when a session starts."

export const NAME_MAX = 40
const COLOR = /^#[0-9a-fA-F]{6}$/
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** `profiles` and `accounts` are the live lists; `editingId` is the profile being edited, or null when creating. */
export function validateProfileForm(values: ProfileFormValues, profiles: Profile[], accounts: Account[], editingId: ProfileId | null): ProfileFormErrors {
  const errors: ProfileFormErrors = {}
  const name = values.name.trim()
  if (name.length < 1 || name.length > NAME_MAX) errors.name = `A profile name needs 1 to ${NAME_MAX} characters.`
  else if (profiles.some((p) => p.id !== editingId && p.name.toLowerCase() === name.toLowerCase())) errors.name = `A profile called "${name}" already exists.`
  if (!COLOR.test(values.color)) errors.color = 'The color must look like #336699.'
  if ([...segmenter.segment(values.icon)].length !== 1) errors.icon = 'The icon must be one emoji or one letter.'
  if (values.accountId === null || values.accountId === '') errors.accountId = 'Choose an account for this profile.'
  else if (!accounts.some((a) => a.id === values.accountId && a.deletedAt === null)) errors.accountId = 'That account does not exist.'
  if (!(PERMISSION_MODES as readonly string[]).includes(values.defaultPermissionMode) || values.defaultPermissionMode === 'bypassPermissions') {
    errors.defaultPermissionMode = 'Choose one of the offered permission modes.'
  }
  return errors
}

/** Adds the entry when it is not in the list, removes it when it is. Never changes the input. */
export function toggleInList<T>(list: readonly T[], entry: T): T[] {
  return list.includes(entry) ? list.filter((x) => x !== entry) : [...list, entry]
}

export interface McpChoice extends McpServerOption {
  selected: boolean
  /** Selected on the profile but no longer in `~/.claude.json`: still listed so it can be unchecked. */
  missing: boolean
}

/** The rows of the MCP checklist: every configured server by name, plus selected names that are gone. */
export function mcpChoices(options: readonly McpServerOption[], selected: readonly string[]): McpChoice[] {
  const rows: McpChoice[] = options.map((o) => ({ ...o, selected: selected.includes(o.name), missing: false }))
  for (const name of selected) {
    if (!options.some((o) => o.name === name)) rows.push({ name, source: '', transport: 'other', hasSecrets: false, selected: true, missing: true })
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name))
}

/** Decision 64: items of `~/.claude` show up in sessions under the `shared:` prefix. Only skills, agents and commands are namespaced. */
export const SHARED_PREFIX = 'shared:'
export function sharedPrefixApplies(sharedItems: readonly SharedItem[]): boolean {
  return sharedItems.some((item) => item === 'skills' || item === 'agents' || item === 'commands')
}
