import type { AccountId, SessionId, SessionSummary, Space } from '../../../../../shared/contracts'
import type { BrainModelInput, BrainNeuron } from '../../model'
import { foldGroup, groupOf, orderGroups } from '../groups'

export interface MapSession {
  id: SessionId
  value: number
  neuron: BrainNeuron
}
export interface MapGroup {
  id: string
  label: string
  value: number
  sessions: MapSession[]
}
export interface MapAccount {
  id: AccountId
  title: string
  value: number
  groups: MapGroup[]
}

/** P22: a session without a token count (or with 0) weighs 1,000 tokens of area. */
const NO_TOKENS_VALUE = 1000

/**
 * Slice 173 B2: the treemap tree. Accounts in `model.accounts` order, per account the groups (spaces in lobe order, at most 8, the rest in
 * `Other spaces`, then `Chats`, P13), per group the sessions; every `value` is the sum of the tokens below it.
 */
export function toMap(input: { model: BrainModelInput; summaries: SessionSummary[]; spaces: Space[]; chatFolder: string }): MapAccount[] {
  const pathOf = new Map(input.summaries.map((s) => [s.id, s.projectPath]))
  const raw = new Map(input.model.neurons.map((n) => [n.id, groupOf({ projectPath: pathOf.get(n.id) ?? '' }, input.spaces, input.chatFolder)]))
  const out: MapAccount[] = []
  for (const account of input.model.accounts) {
    const neurons = input.model.neurons.filter((n) => n.accountId === account.id)
    if (neurons.length === 0) continue
    const ordered = orderGroups(new Set(neurons.map((n) => raw.get(n.id)!)), input.spaces)
    const kept = new Set(ordered.map((g) => g.id))
    const groups: MapGroup[] = ordered.map((g) => {
      const sessions: MapSession[] = neurons
        .filter((n) => foldGroup(raw.get(n.id)!, kept) === g.id)
        .map((n) => ({ id: n.id, value: typeof n.tokens === 'number' && n.tokens > 0 ? n.tokens : NO_TOKENS_VALUE, neuron: n }))
      return { id: g.id, label: g.label, value: sessions.reduce((a, s) => a + s.value, 0), sessions }
    })
    out.push({ id: account.id, title: account.line1, value: groups.reduce((a, g) => a + g.value, 0), groups })
  }
  return out
}

function channel(c: number): number {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

/** B3: the text colours on a `#RRGGBB` fill: white when its relative luminance is below 0.4, else the dark ink. */
export function textColours(fill: string): { title: string; sub: string } {
  const hex = /^#?([0-9a-f]{6})/i.exec(fill)?.[1] ?? '000000'
  const n = parseInt(hex, 16)
  const luminance = 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  return luminance < 0.4 ? { title: '#FFFFFF', sub: 'rgba(255,255,255,0.8)' } : { title: '#14171C', sub: 'rgba(20,23,28,0.75)' }
}
