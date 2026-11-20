/** Pure helpers of the foldable sidebar sections (slice 23, decision 92). The component state lives in ShellProvider. */

export type SidebarSectionId = 'profiles' | 'accounts' | 'chats' | 'spaces' | 'scheduled'
export const SIDEBAR_SECTIONS: readonly SidebarSectionId[] = ['profiles', 'accounts', 'chats', 'spaces', 'scheduled']
export const SECTIONS_STORAGE_KEY = 'claunes.sidebar.collapsed'

/** null, invalid JSON, a non-array → empty; keeps only known ids, duplicates once. */
export function parseCollapsed(stored: string | null): Set<SidebarSectionId> {
  if (stored === null) return new Set()
  let value: unknown
  try {
    value = JSON.parse(stored)
  } catch {
    return new Set()
  }
  if (!Array.isArray(value)) return new Set()
  return new Set(SIDEBAR_SECTIONS.filter((id) => value.includes(id)))
}

/** JSON array in SIDEBAR_SECTIONS order, e.g. '["profiles","spaces"]'; an empty set → '[]'. */
export function serializeCollapsed(collapsed: ReadonlySet<SidebarSectionId>): string {
  return JSON.stringify(SIDEBAR_SECTIONS.filter((id) => collapsed.has(id)))
}

/** New set with `id` added or removed; never mutates the input. */
export function toggleSection(collapsed: ReadonlySet<SidebarSectionId>, id: SidebarSectionId): Set<SidebarSectionId> {
  const next = new Set(collapsed)
  if (!next.delete(id)) next.add(id)
  return next
}
