import type { AccountId, SessionId, SessionSummary, Space } from '../../../../../shared/contracts'
import type { BrainNeuron } from '../../model'
import { agentState, type AgentState } from '../agentState'
import { foldGroup, groupOf, orderGroups } from '../groups'

/** Slice 179 B1: the numbers of the Lines picture, in pixels. */
export const HEAD = 66
const FOLDED_W = 76
const MIN_PLATFORM_W = 160
const GAP = 8
const MIN_ROW = 44
const MIN_ROW_GAP = 12
const MAX_ROW_GAP = 60
const NEST = 22

export interface LineTrain {
  id: string
  kind: 'session' | 'parked'
  neuron: BrainNeuron | null
  parkedIds: SessionId[]
  state: AgentState
  row: number
  col: number
  x: number
  y: number
  w: number
  h: number
  cy: number
  folded: boolean
  tight: boolean
}

export interface LineLayout {
  contentW: number
  contentH: number
  L: number
  R: number
  cols: { id: string; label: string; x: number; w: number; folded: boolean; waiting: number }[]
  rows: { accountId: AccountId; mid: number; h: number }[]
  trains: LineTrain[]
}

export interface LinesInput {
  neurons: readonly BrainNeuron[]
  groupOfId: ReadonlyMap<SessionId, string>
  groups: readonly { id: string; label: string }[]
  accountIds: readonly AccountId[]
  width: number
  height: number
  unfolded: ReadonlySet<string>
}

/** The key of a cell (an account on a space) in the set of unfolded cells. */
export const cellKey = (accountId: AccountId, groupId: string): string => `${accountId}|${groupId}`

/** A held session waits for an answer: it needs a tall train with buttons. */
export const isHeld = (state: AgentState): boolean => state === 'waiting' || state === 'error' || state === 'limit'
const isCalm = (state: AgentState): boolean => state === 'idle' || state === 'stopped' || state === 'done'
const heightOf = (state: AgentState): number => (isHeld(state) ? 90 : isCalm(state) ? 28 : 34)

/** The x of a minute from now on the track ahead: 180 minutes over the right zone, 22 in and 40 from the end. */
export function minuteX(layout: Pick<LineLayout, 'R' | 'contentW'>, minutes: number): number {
  return layout.R + 22 + (minutes / 180) * (layout.contentW - layout.R - 62)
}

/**
 * The groups of the sessions shown (B1.1): the first 8 spaces of the sidebar order, then `Other spaces` and `Chats`;
 * a session of a ninth space is in `other`, a plain chat in `chats`.
 */
export function linesGroups(
  neurons: readonly Pick<BrainNeuron, 'id'>[],
  summaries: readonly Pick<SessionSummary, 'id' | 'projectPath'>[],
  spaces: readonly Space[],
  chatFolder: string
): { groupOfId: Map<SessionId, string>; groups: { id: string; label: string }[] } {
  const byId = new Map(summaries.map((s) => [s.id, s]))
  const raw = new Map<SessionId, string>()
  for (const n of neurons) {
    const s = byId.get(n.id)
    raw.set(n.id, s ? groupOf(s, spaces, chatFolder) : 'other')
  }
  const groups = orderGroups(new Set(raw.values()), spaces)
  const kept = new Set(groups.map((g) => g.id))
  const groupOfId = new Map([...raw].map(([id, g]) => [id, foldGroup(g, kept)]))
  return { groupOfId, groups }
}

/** The sessions of a cell in model order, a nested session right below its parent when the parent is in the cell too. */
function nested(list: readonly BrainNeuron[]): { neuron: BrainNeuron; nested: boolean }[] {
  const ids = new Set(list.map((n) => n.id))
  const children = new Map<SessionId, BrainNeuron[]>()
  const roots: BrainNeuron[] = []
  for (const n of list) {
    if (n.parentId !== null && n.parentId !== n.id && ids.has(n.parentId)) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n])
    else roots.push(n)
  }
  const out: { neuron: BrainNeuron; nested: boolean }[] = []
  const seen = new Set<SessionId>()
  const walk = (n: BrainNeuron, isNested: boolean): void => {
    if (seen.has(n.id)) return
    seen.add(n.id)
    out.push({ neuron: n, nested: isNested })
    for (const c of children.get(n.id) ?? []) walk(c, true)
  }
  for (const r of roots) walk(r, false)
  // A parent loop leaves sessions unreached: they still show.
  for (const n of list) walk(n, false)
  return out
}

interface Item {
  id: string
  kind: 'session' | 'parked'
  neuron: BrainNeuron | null
  parkedIds: SessionId[]
  state: AgentState
  h: number
  nested: boolean
}

const sumOf = (items: readonly Item[]): number => items.reduce((n, i) => n + i.h + GAP, -GAP)

/** B1: platforms, rows and trains, in pixels. Pure. */
export function layoutLines(input: LinesInput): LineLayout {
  const { neurons, groupOfId, groups, accountIds, width, height, unfolded } = input
  const stateOf = new Map(neurons.map((n) => [n.id, agentState(n)]))
  const groupOfNeuron = (n: BrainNeuron): string => groupOfId.get(n.id) ?? 'other'

  const platforms = groups.filter((g) => neurons.some((n) => groupOfNeuron(n) === g.id))
  const many = platforms.length > 5
  const L = many ? 156 : 176
  const rightZone = many ? 232 : 264
  const folded = platforms.map((g) => many && neurons.filter((n) => groupOfNeuron(n) === g.id).every((n) => isCalm(stateOf.get(n.id)!)))
  const nFolded = folded.filter(Boolean).length
  const nOpen = platforms.length - nFolded
  const contentW = Math.max(width, L + rightZone + nFolded * FOLDED_W + nOpen * MIN_PLATFORM_W)
  const R = contentW - rightZone
  const openW = nOpen > 0 ? (R - L - nFolded * FOLDED_W) / nOpen : 0
  let x = L
  const cols: LineLayout['cols'] = platforms.map((g, i) => {
    const w = folded[i] ? FOLDED_W : openW
    const col = {
      id: g.id,
      label: g.label,
      x,
      w,
      folded: folded[i]!,
      waiting: neurons.filter((n) => groupOfNeuron(n) === g.id && isHeld(stateOf.get(n.id)!)).length
    }
    x += w
    return col
  })

  // Rows: the accounts with a session, in account order, an unknown account last; with no session at all, every live account.
  const known = new Set(accountIds)
  const withSessions = new Set(neurons.map((n) => n.accountId))
  const unknown = [...new Set(neurons.map((n) => n.accountId).filter((id) => !known.has(id)))]
  const rowIds = neurons.length === 0 ? [...accountIds] : [...accountIds.filter((id) => withSessions.has(id)), ...unknown]

  const cell = (accountId: AccountId, col: number, park: boolean): Item[] => {
    const group = platforms[col]!.id
    const mine = neurons.filter((n) => n.accountId === accountId && groupOfNeuron(n) === group)
    const calm = mine.filter((n) => isCalm(stateOf.get(n.id)!))
    const parkIt = park && !cols[col]!.folded && calm.length > 1 && !unfolded.has(cellKey(accountId, group))
    const shown = parkIt ? mine.filter((n) => !isCalm(stateOf.get(n.id)!)) : mine
    const items: Item[] = nested(cols[col]!.folded ? shown.map((n) => ({ ...n, parentId: null })) : shown).map(({ neuron, nested: isNested }) => {
      const real = mine.find((n) => n.id === neuron.id)!
      const state = stateOf.get(real.id)!
      return { id: real.id, kind: 'session' as const, neuron: real, parkedIds: [], state, h: heightOf(state), nested: isNested }
    })
    if (parkIt) items.push({ id: `parked:${cellKey(accountId, group)}`, kind: 'parked', neuron: null, parkedIds: calm.map((n) => n.id), state: 'idle', h: 28, nested: false })
    return items
  }
  const build = (park: boolean): { accountId: AccountId; cells: Item[][]; h: number }[] =>
    rowIds.map((accountId) => {
      const cells = cols.map((_, c) => cell(accountId, c, park))
      return { accountId, cells, h: Math.max(MIN_ROW, ...cells.map(sumOf)) }
    })
  const needed = (rows: readonly { h: number }[]): number => HEAD + rows.reduce((n, r) => n + r.h, 0) + rows.length * MIN_ROW_GAP

  let built = build(false)
  if (needed(built) > height) built = build(true)

  const total = built.reduce((n, r) => n + r.h, 0)
  const gap = built.length === 0 ? 0 : Math.max(MIN_ROW_GAP, Math.min(MAX_ROW_GAP, (height - HEAD - total) / built.length))
  const pad = many ? 19 : 26
  const inset = many ? 45 : 52
  const trains: LineTrain[] = []
  const rows: LineLayout['rows'] = []
  let y = HEAD + gap / 2
  built.forEach((row, r) => {
    const mid = y + row.h / 2
    rows.push({ accountId: row.accountId, mid, h: row.h })
    row.cells.forEach((items, c) => {
      const col = cols[c]!
      let yy = mid - sumOf(items) / 2
      for (const item of items) {
        const ind = item.nested && !col.folded ? NEST : 0
        const w = col.folded ? 32 : col.w - inset - ind
        trains.push({
          id: item.id,
          kind: item.kind,
          neuron: item.neuron,
          parkedIds: item.parkedIds,
          state: item.state,
          row: r,
          col: c,
          x: col.folded ? col.x + 22 : col.x + pad + ind,
          y: yy,
          w,
          h: item.h,
          cy: yy + item.h / 2,
          folded: col.folded,
          tight: !col.folded && w < 160
        })
        yy += item.h + GAP
      }
    })
    y += row.h + gap
  })

  return { contentW, contentH: Math.max(height, HEAD + total + built.length * gap), L, R, cols, rows, trains }
}
