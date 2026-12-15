import type { SessionSummary, Space } from '../../../../shared/contracts'
import { LOBE_HUES, type BrainAccount, type BrainModelInput } from '../model'
import { ACCOUNT_COLOR } from './colors'
import { foldGroup, groupOf, orderGroups } from './groups'

/** B4.3: `<n> sessions · <w> working · <k> needs you`, singular `1 session`, the needs part only above 0. */
function lineTwo(n: number, working: number, needs: number): string {
  return `${n === 1 ? '1 session' : `${n} sessions`} · ${working} working${needs > 0 ? ` · ${needs} needs you` : ''}`
}

/**
 * Slice 169b B4: the Spaces lens. The same neurons, links and sizes as the Accounts model, grouped one lobe per space (plus `Other spaces`
 * and `Chats`) with the account as a ring around each neuron; the lobes are neutral (no hue, no usage arcs).
 */
export function toSpacesModel(model: BrainModelInput, input: { summaries: readonly SessionSummary[]; spaces: readonly Space[]; chatFolder: string }): BrainModelInput {
  const pathOf = new Map(input.summaries.map((s) => [s.id, s.projectPath]))
  const raw = new Map(model.neurons.map((n) => [n.id, groupOf({ projectPath: pathOf.get(n.id) ?? '' }, input.spaces, input.chatFolder)]))
  const groups = orderGroups(new Set(raw.values()), input.spaces)
  const kept = new Set(groups.map((g) => g.id))
  const hueOf = new Map(model.accounts.map((a) => [a.id, a.hue]))
  const neurons = model.neurons.map((n) => {
    const hue = hueOf.get(n.accountId)
    const slot = Math.max(0, LOBE_HUES.indexOf(hue as (typeof LOBE_HUES)[number]))
    return { ...n, accountId: foldGroup(raw.get(n.id)!, kept), ring: ACCOUNT_COLOR[slot]!, ringAccountId: n.accountId }
  })
  const accounts: BrainAccount[] = []
  for (const g of groups) {
    const members = neurons.filter((n) => n.accountId === g.id)
    if (members.length === 0) continue
    accounts.push({
      id: g.id,
      label: g.label,
      line1: g.label,
      line2: lineTwo(members.length, members.filter((n) => n.look === 'working').length, members.filter((n) => n.needsMe).length),
      hue: null,
      intensity: 0,
      arcs: []
    })
  }
  return { neurons, accounts, links: model.links, big: model.big, maxTokens: model.maxTokens, needsCount: model.needsCount }
}
