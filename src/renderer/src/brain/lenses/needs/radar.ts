import type { AccountId, SessionId, SessionStateChange, SessionSummary } from '../../../../../shared/contracts'
import type { BrainModelInput } from '../../model'

export type NeedsKind = 'Permission' | 'Question' | 'Out of usage' | 'Error'

export interface NeedsItem {
  id: SessionId
  title: string
  accountId: AccountId
  kind: NeedsKind
  text: string
  requestId: string | null
  ageMs: number
}

/** The outer radius of the radar's rings (P26). */
export const RMAX = 230

/** P26: the distance from the centre of a wait of `minutes`: a square-root scale that stops at 60 minutes. */
export function radius(minutes: number): number {
  return 18 + Math.sqrt(Math.min(Math.max(0, minutes), 60) / 60) * RMAX * 0.92
}

const NEED_STATES = new Set(['limit', 'error', 'waiting'])

/** B1: one item per session that needs the user, the oldest wait first, then title A-Z (P26). */
export function toNeeds(input: { model: BrainModelInput; summaries: SessionSummary[]; changes: SessionStateChange[]; now: number }): NeedsItem[] {
  const { model, summaries, changes, now } = input
  const byId = new Map(summaries.map((s) => [s.id, s]))
  const newestChange = new Map<SessionId, number>()
  for (const c of changes) {
    if (!NEED_STATES.has(c.state)) continue
    const at = Date.parse(c.at)
    if (Number.isFinite(at) && at > (newestChange.get(c.sessionId) ?? -Infinity)) newestChange.set(c.sessionId, at)
  }
  const items = model.neurons
    .filter((n) => n.needsMe)
    .map((n): NeedsItem => {
      const s = byId.get(n.id)
      const kind: NeedsKind = n.kind === 'Out of usage' ? 'Out of usage' : s?.status === 'error' ? 'Error' : n.kind === 'Pending permission' ? 'Permission' : 'Question'
      const waiting = kind === 'Permission' || kind === 'Question'
      const stamp = waiting && s?.needsMeSince ? Date.parse(s.needsMeSince) : NaN
      const since = Number.isFinite(stamp) ? stamp : (newestChange.get(n.id) ?? now)
      return { id: n.id, title: n.title, accountId: n.accountId, kind, text: n.text, requestId: n.requestId, ageMs: Math.max(0, now - since) }
    })
  return items.sort((a, b) => b.ageMs - a.ageMs || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0))
}
