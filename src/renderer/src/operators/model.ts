import { isChatPath } from '../../../shared/chat'
import { INSTRUCTIONS_MAX, OPERATOR_NAME_MAX, operatorOfPath } from '../../../shared/operators'
import type { Account, AccountId, AccountStatus, NewOperator, Operator, Profile, SessionSummary } from '../../../shared/contracts'
import { CODEX_TAG, COPILOT_TAG, LOCAL_TAG, isCodexAccount, isCopilotAccount, isLocalAccount } from '../../../shared/provider'
import { authStateOf } from '../shell/store'
import { startableProfiles } from '../overview/profileFilters'

/** Slice 210b (B5.2, B6, B7): the pure rules of the Operators section, its dialog and its screen; the components only wire them. */

/** Slice 231 (P1): the id of the built-in Dozer block in the expanded set; operator ids are UUIDs. */
export const DOZER_BLOCK_ID = 'dozer'

/** The Done group of an operator shows this many; the rest is reached through the Archive. */
export const OPERATOR_DONE_LIMIT = 50

export interface OperatorEntry {
  operator: Operator
  icon: string | null
  color: string | null
  live: SessionSummary[]
  done: SessionSummary[]
  doneCount: number
  waiting: number
  unread: boolean
  warning: string | null
}

/** The later of start and end: what "newest activity" means for ordering (the rule of `chats/model.ts`). */
function activityOf(s: Pick<SessionSummary, 'startedAt' | 'endedAt'>): string {
  return s.endedAt !== null && s.endedAt > s.startedAt ? s.endedAt : s.startedAt
}

function byActivity(a: SessionSummary, b: SessionSummary): number {
  const x = activityOf(a)
  const y = activityOf(b)
  if (x !== y) return x < y ? 1 : -1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

const byName = (a: Operator, b: Operator): number => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** B5.2: one entry per operator that is not removed, sorted by name. Scheduled runs and their children stay in the Scheduled section. */
export function operatorEntries(
  operators: readonly Operator[],
  summaries: readonly SessionSummary[],
  profiles: readonly Profile[],
  accounts: readonly Account[],
  authByAccount: Record<AccountId, AccountStatus>
): OperatorEntry[] {
  const runIds = new Set(summaries.filter((s) => s.scheduleId !== undefined && s.scheduleId !== null).map((s) => s.id))
  const mine = (s: SessionSummary): boolean => (s.scheduleId === undefined || s.scheduleId === null) && !(s.parentSessionId != null && runIds.has(s.parentSessionId))
  const candidates = summaries.filter(mine)
  return operators
    .filter((o) => o.removedAt === null)
    .sort(byName)
    .map((operator) => {
      const own = candidates.filter((s) => operatorOfPath([operator], s.projectPath) !== undefined)
      const isLive = (s: SessionSummary): boolean => s.origin === 'dozer' && s.status !== 'done'
      const live = own.filter(isLive).sort(byActivity)
      const rest = own.filter((s) => !isLive(s)).sort(byActivity)
      const profile = profiles.find((p) => p.id === operator.profileId && p.deletedAt === null)
      const account = profile?.accountId ? accounts.find((a) => a.id === profile.accountId && a.deletedAt === null) : undefined
      const warning = profile === undefined ? 'Profile deleted' : account !== undefined && authStateOf(account, authByAccount) === 'needs_login' ? 'Account needs login' : null
      return {
        operator,
        icon: operator.icon ?? profile?.icon ?? null,
        color: operator.color ?? profile?.color ?? null,
        live,
        done: rest.slice(0, OPERATOR_DONE_LIMIT),
        doneCount: rest.length,
        waiting: live.filter((s) => s.status === 'waiting').length,
        unread: live.some((s) => s.unread),
        warning
      }
    })
}

/** Slice 210c (B10.3): the chats of the built-in operator Dozer (`assistant === true`, in the chat folder), by the rules of `chatsOf`: live newest first, Done newest 50. */
export function dozerChats(summaries: readonly SessionSummary[], chatFolder: string): { live: SessionSummary[]; done: SessionSummary[]; doneCount: number } {
  const chats = summaries.filter((s) => s.assistant === true && isChatPath(s.projectPath, chatFolder))
  const isLive = (s: SessionSummary): boolean => s.origin === 'dozer' && s.status !== 'done'
  const live = chats.filter(isLive).sort(byActivity)
  const rest = chats.filter((s) => !isLive(s)).sort(byActivity)
  return { live, done: rest.slice(0, OPERATOR_DONE_LIMIT), doneCount: rest.length }
}

export type DoneGroup = { kind: 'dozer' } | { kind: 'operator'; operatorId: string }

/** Slice 219a (B2.2): the Done group that holds the selection, Dozer's first; null when the selection is in none. Since slice 231 the section expands with `autoExpand`; this is kept (waldo). */
export function doneGroupOf(
  activeId: string | null,
  entries: readonly Pick<OperatorEntry, 'operator' | 'done'>[],
  dozerDone: readonly Pick<SessionSummary, 'id'>[]
): DoneGroup | null {
  if (activeId === null) return null
  if (dozerDone.some((s) => s.id === activeId)) return { kind: 'dozer' }
  const entry = entries.find((e) => e.done.some((s) => s.id === activeId))
  return entry === undefined ? null : { kind: 'operator', operatorId: entry.operator.id }
}

/** B1.2 of slice 214 (P1): the profiles on a live account (`startableProfiles`: main refuses a conversation on a profile without one), whatever the provider. Sorted by name. */
export function operatorProfiles(profiles: readonly Profile[], accounts: readonly Account[]): Profile[] {
  return startableProfiles(profiles, accounts).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1))
}

/** B1.2: the text of a select row: the profile's name, then its provider tag as the profile lists show it (`Codex`, `Copilot`, `Local`; nothing for Claude). */
export function operatorProfileLabel(profile: Pick<Profile, 'name' | 'accountId'>, accounts: readonly Account[]): string {
  const account = profile.accountId ? accounts.find((a) => a.id === profile.accountId && a.deletedAt === null) : undefined
  const tag = isCodexAccount(account) ? CODEX_TAG : isCopilotAccount(account) ? COPILOT_TAG : isLocalAccount(account) ? LOCAL_TAG : null
  return tag === null ? profile.name : `${profile.name} · ${tag}`
}

/** B6.3: true when the profile's account is a Codex one. */
export function isCodexProfile(profileId: string, profiles: readonly Profile[], accounts: readonly Account[]): boolean {
  const profile = profiles.find((p) => p.id === profileId)
  const account = profile?.accountId ? accounts.find((a) => a.id === profile.accountId && a.deletedAt === null) : undefined
  return isCodexAccount(account)
}

/** B6.1: the default profile when it is in the list, else the first, else ''. */
export function preselectedProfileId(options: readonly Profile[]): string {
  return options.find((p) => p.isDefault)?.id ?? options[0]?.id ?? ''
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const COLOR = /^#[0-9a-fA-F]{6}$/

/** B2.1 as main counts it: the name is trimmed and its length is in code points (not UTF-16 units). */
export function problemWithName(name: string): string | null {
  const trimmed = name.trim()
  if (trimmed === '') return 'Give it a name.'
  if ([...trimmed].length > OPERATOR_NAME_MAX) return `Names can be ${OPERATOR_NAME_MAX} characters at most.`
  return null
}

/** B2.3: nothing, or exactly one grapheme. */
export function problemWithIcon(icon: string): string | null {
  return icon === '' || [...segmenter.segment(icon)].length === 1 ? null : 'One emoji or one letter.'
}

/** B2.4: instructions are counted in UTF-16 units, as main does. */
export function problemWithInstructions(text: string): string | null {
  return text.length > INSTRUCTIONS_MAX ? 'Instructions can be 20,000 characters at most.' : null
}

export const isHexColor = (color: string): boolean => COLOR.test(color)

export interface NewOperatorValues {
  name: string
  profileId: string
  /** '' for no icon. */
  icon: string
  /** null is `As the profile`. */
  color: string | null
  instructions: string
  useExisting: boolean
  folder: string
}

/**
 * B6.3: the request for `api.operators.create`. Main refuses '' as an icon (it wants `null`) and refuses '' or null as an existing folder,
 * so the icon is `null` when empty and `existingFolder` is left out unless the box is ticked and a path is typed.
 */
export function buildNewOperator(values: NewOperatorValues): NewOperator {
  const request: NewOperator = { name: values.name.trim(), profileId: values.profileId, icon: values.icon.trim() === '' ? null : values.icon, color: values.color, instructions: values.instructions }
  const folder = values.folder.trim()
  if (values.useExisting && folder !== '') request.existingFolder = folder
  return request
}

/** B7.4: the open conversations main counts before it lets an operator go: Dozer sessions of its folder that are not Done (scheduled runs included). */
export function openConversationCount(operator: Pick<Operator, 'homePath' | 'removedAt'>, summaries: readonly SessionSummary[]): number {
  return summaries.filter((s) => s.origin === 'dozer' && s.status !== 'done' && operatorOfPath([operator], s.projectPath) !== undefined).length
}

/** B7.4: the text beside a disabled Remove. */
export function openConversationsText(n: number): string {
  return `Mark its ${n} open conversation${n === 1 ? '' : 's'} Done first.`
}

/** B5.4: the folded operator rows in renderer localStorage. Since slice 231 (P2) the key is no longer read or written. */
export const foldedKey = 'dozer.sidebar.operatorsFolded'

export function parseFolded(raw: string | null): Set<string> {
  if (raw === null) return new Set()
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? new Set(value.filter((v): v is string => typeof v === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

export function serializeFolded(folded: ReadonlySet<string>): string {
  return JSON.stringify([...folded].sort())
}

/** The fields of the operator's screen as typed; `icon` '' is none. */
export interface OperatorDraft {
  name: string
  profileId: string
  icon: string
  color: string | null
  instructions: string
  showFiles: boolean
}

export function draftOf(operator: Operator, profileExists: boolean): OperatorDraft {
  return { name: operator.name, profileId: profileExists ? operator.profileId : '', icon: operator.icon ?? '', color: operator.color, instructions: operator.instructions, showFiles: operator.showFiles }
}

/** B7.3: the changes `Save` sends: only what differs from the stored operator. Empty when nothing changed. */
export function changesOf(operator: Operator, draft: OperatorDraft): Partial<Pick<Operator, 'name' | 'profileId' | 'icon' | 'color' | 'instructions' | 'showFiles'>> {
  const changes: ReturnType<typeof changesOf> = {}
  if (draft.name.trim() !== operator.name) changes.name = draft.name.trim()
  if (draft.profileId !== '' && draft.profileId !== operator.profileId) changes.profileId = draft.profileId
  const icon = draft.icon.trim() === '' ? null : draft.icon
  if (icon !== operator.icon) changes.icon = icon
  if (draft.color !== operator.color) changes.color = draft.color
  if (draft.instructions !== operator.instructions) changes.instructions = draft.instructions
  if (draft.showFiles !== operator.showFiles) changes.showFiles = draft.showFiles
  return changes
}
