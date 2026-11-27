/**
 * Pure rules of the "Make this the default for this folder" checkbox in the New session dialog (decision 88).
 * The component only wires them to its state.
 */

/** An absolute folder as the main process accepts it: POSIX `/…`, a Windows drive (`C:\` or `C:/`), or a UNC share (`\\server\share`). */
export function isAbsoluteFolder(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')
}

export type PinAction = { kind: 'set'; profileId: string } | { kind: 'clear' } | { kind: 'none' }

/** The pin of a folder from the dialog's map (the path is trimmed first): null for '' or an unknown path. */
export function pinnedFor(path: string, pinned: Readonly<Record<string, string | null>>): string | null {
  const folder = path.trim()
  return folder === '' ? null : (pinned[folder] ?? null)
}

/** The box is checked when the selected profile is the pin. */
export function isPinned(selectedProfileId: string, pin: string | null): boolean {
  return selectedProfileId !== '' && selectedProfileId === pin
}

/**
 * What a Start does to the pin: a checked box pins the selected profile (unless it already is the pin); an unchecked box
 * clears the pin when the selected profile was the pin; anything else leaves it alone.
 */
export function pinActionOnStart(input: { checked: boolean; selectedProfileId: string; pinnedProfileId: string | null }): PinAction {
  const { checked, selectedProfileId, pinnedProfileId } = input
  if (checked) return selectedProfileId !== pinnedProfileId ? { kind: 'set', profileId: selectedProfileId } : { kind: 'none' }
  return pinnedProfileId !== null && selectedProfileId === pinnedProfileId ? { kind: 'clear' } : { kind: 'none' }
}
