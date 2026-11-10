export type HeadToggle = { label: string; showAll: boolean } | null

/** The Show all (n) / Show fewer toggle of the Spaces header (slice 61 B1). */
export function headToggle(o: { folded: boolean; filtered: boolean; query: string; showAll: boolean; more: number; collapsible: boolean }): HeadToggle {
  if (o.folded) return null
  if (o.more > 0) return { label: 'Show all (' + o.more + ')', showAll: true }
  if (!o.filtered && o.showAll && o.query.trim() === '' && o.collapsible) return { label: 'Show fewer', showAll: false }
  return null
}
