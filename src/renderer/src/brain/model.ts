import type { Account, AccountId, AccountStatus, AccountUsage, BrainSnapshot, Profile, SessionId, SessionSummary } from '../../../shared/contracts'
import { providerOf } from '../../../shared/provider'
import { limitLabel } from '../../../shared/usageLimit'
import { accountOfSummary } from '../accounts/labels'
import { subscriptionLabel } from '../accounts/summary'

export type Runtime = 'claude' | 'codex' | 'copilot'
export type Look = 'working' | 'waiting' | 'idle' | 'interrupted' | 'error' | 'done'
export type CardKind = 'Pending permission' | 'Question' | 'Out of usage' | 'Last output'

/** P6, P14: a session that turned Done while this renderer ran stays 10 minutes, fading. */
export const DONE_FADE_MS = 600_000
/** Prototype: the done core alpha at the start of the fade. */
export const DONE_CORE_START = 0.62
/** P16: lobe hues, by the account's index in all live accounts sorted by `createdAt`. */
export const LOBE_HUES = [222, 332, 84, 192, 30, 270, 150, 0] as const
/** More shown neurons than this use the prototype's dense sizes (its 30-agent set). */
export const BIG_FROM = 12
export const RUNTIME_NAME: Record<Runtime, string> = { claude: 'Claude', codex: 'Codex', copilot: 'Copilot' }
/** B6.2 (prototype values): dark first, light second. */
export const RUNTIME_COLOR: Record<Runtime, { dark: string; light: string }> = {
  claude: { dark: '#EE8862', light: '#C9542C' },
  codex: { dark: '#34C9A6', light: '#0A8C72' },
  copilot: { dark: '#AC8EFF', light: '#7050D6' }
}

export interface BrainNeuron {
  id: SessionId
  title: string
  runtime: Runtime
  accountId: AccountId
  accountLabel: string
  look: Look
  /** B6.4: it stays lit under "Needs me only". */
  needsMe: boolean
  unread: boolean
  /** Hotfix 105: running tasks (subagents, shells, monitors, workflows, decision 1150), drawn as satellites; 0 when Done. */
  tasks: number
  tokens: number | null
  /** Prototype `addNode`: radius from tokens / maxTokens. */
  r: number
  /** The parent session when it is shown too. */
  parentId: SessionId | null
  /** Done sessions only: when this renderer saw the change. */
  doneAt: number | null
  kind: CardKind
  text: string
  /** Set while the session waits on a permission main still holds (Allow and Deny). */
  requestId: string | null
  /** Slice 176 (B4): the whole command of a plain shell request, when main says it is safe to show whole. */
  whole: string | null
  /** Slice 176 (B3): when a working session did its last thing, once it has been quiet for 10 minutes (from the snapshot); else null. */
  quietSince: number | null
  stateWords: string
  aria: string
  /** Slice 169b (Spaces lens): the account's colour as a ring round the neuron; `accountId` is then the group id and `ringAccountId` the account. */
  ring?: { dark: string; light: string }
  ringAccountId?: AccountId
}

export interface BrainAccount {
  id: AccountId
  label: string
  line1: string
  line2: string
  /** Null (Spaces lens): a neutral lobe without usage arcs. */
  hue: number | null
  /** 0..1 */
  intensity: number
  /** 0, 1 or 2 fractions (0..1): thick arc, thin arc. */
  arcs: number[]
}

export interface BrainLinkModel {
  readerId: SessionId
  targetId: SessionId
  /** Dotted: the two sessions are on different accounts. */
  cross: boolean
}

export interface BrainModelInput {
  neurons: BrainNeuron[]
  accounts: BrainAccount[]
  links: BrainLinkModel[]
  big: boolean
  maxTokens: number
  needsCount: number
}

export interface BrainInput {
  summaries: SessionSummary[]
  accounts: Account[]
  authByAccount: Record<AccountId, AccountStatus>
  usage: Record<AccountId, AccountUsage | null>
  snapshot: BrainSnapshot
  /** Sessions this renderer saw turn Done, with the time. */
  doneSeenAt: Record<SessionId, number>
  now: number
  /** Only to find the account of an old session that recorded none (its profile's account). */
  profiles?: Profile[]
}

/** Prototype `addNode`: `(big ? 5.5 : 9) + (big ? 10 : 17) * sqrt(min(1, tok / max))`; no count is the minimum. */
export function radiusFor(tokens: number | null | undefined, maxTokens: number, big: boolean): number {
  const t = typeof tokens === 'number' && Number.isFinite(tokens) && tokens > 0 ? tokens : 0
  const share = Math.sqrt(Math.min(1, t / Math.max(1, maxTokens)))
  return (big ? 5.5 : 9) + (big ? 10 : 17) * share
}

/** B7.2: whole thousands, `<1k` below 1,000. */
export function tokensLabel(tokens: number | null | undefined): string {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens)) return 'tokens: not reported'
  return tokens < 1000 ? '<1k tokens' : `${Math.round(tokens / 1000)}k tokens`
}

/** The done core alpha: 0.62 at the start, 0 after 600 s. */
export function doneFade(doneAt: number, now: number): number {
  const left = 1 - (now - doneAt) / DONE_FADE_MS
  return Math.max(0, Math.min(1, left)) * DONE_CORE_START
}

function runtimeOf(account: Account | undefined): Runtime {
  const provider = providerOf(account)
  return provider === 'codex' ? 'codex' : provider === 'copilot' ? 'copilot' : 'claude'
}

/** B6.4: what the table calls "Needs me" (waiting, error, out of usage); a Done session never does. */
function needsYou(s: Pick<SessionSummary, 'status' | 'usageLimit'>): boolean {
  if (s.status === 'done') return false
  return s.status === 'waiting' || s.status === 'error' || !!s.usageLimit
}

/** The count on the sidebar pill and on the Needs me only button, from the overview summaries. */
export function needsYouCount(summaries: readonly SessionSummary[]): number {
  return summaries.filter((s) => s.origin === 'claunes' && s.trashedAt === undefined && needsYou(s)).length
}

/** Hotfix 105: the running tasks of a session that is not Done (the live overlay of slices 98 and 101). */
function tasksOf(s: SessionSummary): number {
  const n = s.runningTasks ?? 0
  return s.status !== 'done' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

function lookOf(s: SessionSummary): Look {
  if (s.status === 'done') return 'done'
  if (s.usageLimit) return 'waiting'
  // Hotfix 105: an idle session whose subagents still run is busy, as the sidebar's green says.
  if (s.status === 'idle' && tasksOf(s) > 0) return 'working'
  return s.status
}

function baseWordsOf(s: SessionSummary): string {
  if (s.status !== 'done' && s.usageLimit) return 'out of usage'
  switch (s.status) {
    case 'waiting':
      return 'waiting for you'
    default:
      return s.status
  }
}

/** Hotfix 105: plus ` · N task(s) running` on every state but Done (the sidebar says it on idle only). */
function stateWordsOf(s: SessionSummary): string {
  const n = tasksOf(s)
  const suffix = n === 0 ? '' : n === 1 ? ' · 1 task running' : ` · ${n} tasks running`
  return baseWordsOf(s) + suffix
}

function percentText(value: number): string {
  return `${Math.round(value)}%`
}

function lobeOf(account: Account | undefined, accountId: AccountId, index: number, status: AccountStatus | undefined, usage: AccountUsage | null | undefined): BrainAccount {
  const label = account?.label ?? 'Unknown account'
  const plan = status?.subscriptionType ? subscriptionLabel(status.subscriptionType) : null
  const windows = usage?.windows ?? []
  const first = windows[0]
  const second = windows[1]
  const fraction = (percent: number): number => Math.max(0, Math.min(1, (Number.isFinite(percent) ? percent : 0) / 100))
  const arcs = first ? (second ? [fraction(first.percent), fraction(second.percent)] : [fraction(first.percent)]) : []
  return {
    id: accountId,
    label,
    line1: plan ? `${label} · ${plan}` : label,
    line2: first ? [first, second].filter((w): w is NonNullable<typeof w> => !!w).map((w) => `${w.label} ${percentText(w.percent)}`).join('  ·  ') : 'usage unknown',
    hue: LOBE_HUES[index % LOBE_HUES.length]!,
    intensity: arcs.length ? Math.max(...arcs) : 0,
    arcs
  }
}

/** The pure part of the screen: sessions, accounts, usage and the snapshot in, what to draw out (B6). */
export function toBrainModel(input: BrainInput): BrainModelInput {
  const { summaries, accounts, authByAccount, usage, snapshot, doneSeenAt, now } = input
  const live = accounts.filter((a) => a.deletedAt === null)
  const hueIndex = new Map<AccountId, number>(
    [...live].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1)).map((a, i) => [a.id, i])
  )
  const shown = summaries
    .filter((s) => {
      if (s.origin !== 'claunes' || s.trashedAt !== undefined) return false
      if (s.status !== 'done') return true
      const seen = doneSeenAt[s.id]
      return seen !== undefined && now - seen < DONE_FADE_MS
    })
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.id < b.id ? -1 : 1))
  const shownIds = new Set(shown.map((s) => s.id))
  const maxTokens = Math.max(1, ...shown.map((s) => (typeof s.tokens === 'number' && Number.isFinite(s.tokens) ? s.tokens : 0)))
  const big = shown.length > BIG_FROM

  const accountOf = (s: SessionSummary): { id: AccountId; account: Account | undefined } => {
    const found = accountOfSummary(s, input.profiles ?? [], live)
    return { id: found?.id ?? s.accountId ?? 'unknown', account: found }
  }
  const byAccount = new Map<AccountId, Account | undefined>()
  const neurons: BrainNeuron[] = shown.map((s) => {
    const { id: accountId, account } = accountOf(s)
    byAccount.set(accountId, account)
    const runtime = runtimeOf(account)
    const accountLabel = account?.label ?? 'Unknown account'
    const pending = snapshot.pending[s.id]
    const limit = s.status !== 'done' && s.usageLimit ? s.usageLimit : null
    const last = snapshot.lastOutput[s.id]
    let kind: CardKind = 'Last output'
    let text = last ?? 'No output yet'
    let requestId: string | null = null
    let whole: string | null = null
    if (limit) {
      kind = 'Out of usage'
      text = limitLabel(limit)
    } else if (pending && s.status === 'waiting') {
      kind = pending.kind === 'question' ? 'Question' : 'Pending permission'
      text = pending.text
      requestId = pending.kind === 'permission' ? pending.requestId : null
      whole = pending.kind === 'permission' && typeof pending.whole === 'string' ? pending.whole : null
    } else if (s.status === 'waiting') {
      kind = s.waitingKind === 'question' ? 'Question' : 'Pending permission'
    }
    const words = stateWordsOf(s)
    const quietAt = snapshot.quiet?.[s.id] === undefined ? NaN : Date.parse(snapshot.quiet[s.id]!)
    return {
      id: s.id,
      title: s.title,
      runtime,
      accountId,
      accountLabel,
      look: lookOf(s),
      needsMe: needsYou(s),
      unread: s.unread,
      tasks: tasksOf(s),
      tokens: typeof s.tokens === 'number' ? s.tokens : null,
      r: radiusFor(s.tokens, maxTokens, big),
      parentId: s.parentSessionId && shownIds.has(s.parentSessionId) ? s.parentSessionId : null,
      doneAt: s.status === 'done' ? (doneSeenAt[s.id] ?? null) : null,
      kind,
      text,
      requestId,
      whole,
      quietSince: Number.isFinite(quietAt) ? quietAt : null,
      stateWords: words,
      aria: `${s.title}, ${RUNTIME_NAME[runtime]}, ${words}, ${accountLabel}`
    }
  })

  const lobes: BrainAccount[] = [...byAccount.keys()]
    .map((id) => ({ id, order: hueIndex.get(id) ?? live.length }))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    .map(({ id, order }) => lobeOf(byAccount.get(id), id, order, authByAccount[id], usage[id]))

  const accountById = new Map(neurons.map((n) => [n.id, n.accountId]))
  const links = snapshot.links
    .filter((l) => shownIds.has(l.readerId) && shownIds.has(l.targetId))
    .map((l) => ({ readerId: l.readerId, targetId: l.targetId, cross: accountById.get(l.readerId) !== accountById.get(l.targetId) }))

  return { neurons, accounts: lobes, links, big, maxTokens, needsCount: neurons.filter((n) => n.needsMe).length }
}

/** B7.2 foot: the link list of one neuron, `waits on` while its wait is active, else `reads`. */
export function linkNotes(model: BrainModelInput, id: SessionId, waiting: ReadonlySet<string>): string[] {
  const title = (sid: SessionId): string => model.neurons.find((n) => n.id === sid)?.title ?? ''
  return model.links.filter((l) => l.readerId === id).map((l) => `${waiting.has(sparkKey(l.readerId, l.targetId)) ? 'waits on' : 'reads'} ${title(l.targetId)}`)
}

export const sparkKey = (readerId: SessionId, targetId: SessionId): string => `${readerId}>${targetId}`

/** B7.2 meta: `<runtime> · <account label> · <state words>` plus ` · unread result`. */
export function metaLine(n: BrainNeuron): string {
  return `${RUNTIME_NAME[n.runtime]} · ${n.accountLabel} · ${n.stateWords}${n.unread ? ' · unread result' : ''}`
}
