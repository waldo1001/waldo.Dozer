/** Slice 56 (decisions 485-493): the branch of a space as text, and the muted second line of a sidebar row. */
export function branchText(branch: string): string {
  return `⎇ ${branch}`
}

export function branchTitle(branch: string): string {
  return `Branch: ${branch}`
}

/** `⎇ branch · hint` in one muted line; nothing when both are missing. */
export function SpaceSubline({ branch, hint }: { branch: string | null; hint: string | null }): React.JSX.Element | null {
  if (branch === null && hint === null) return null
  return (
    <span className="sp-hint">
      {branch !== null && (
        <span className="sp-branch" title={branchTitle(branch)} aria-label={branchTitle(branch)}>
          {branchText(branch)}
        </span>
      )}
      {hint !== null && (branch !== null ? ` · ${hint}` : hint)}
    </span>
  )
}
