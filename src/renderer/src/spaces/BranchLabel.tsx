import type { SpaceChanges } from '../../../shared/contracts'

/** Slice 56 (decisions 485-493, 495): the branch of a space as text, for the label in its tab strip. */
export function branchText(branch: string): string {
  return `⎇ ${branch}`
}

export function branchTitle(branch: string): string {
  return `Branch: ${branch}`
}

/** Slice 57 (P15): ` (merging)` / ` (rebasing)` after the branch, when the repo is in the middle of one. */
export function stateSuffix(changes: SpaceChanges | null | undefined): string {
  return changes?.state ? ` (${changes.state === 'merging' ? 'merging' : 'rebasing'})` : ''
}

/** Slice 57: the tooltip of the branch label; zero parts are left out. */
export function changesTitle(branch: string, changes: SpaceChanges | null): string {
  if (changes === null) return branchTitle(branch)
  let title = `${branchTitle(branch)}${stateSuffix(changes)}`
  if (changes.changed > 0) title += ` · ${changes.changed} changed`
  if (changes.ahead > 0) title += ` · ${changes.ahead} not pushed`
  return title
}
