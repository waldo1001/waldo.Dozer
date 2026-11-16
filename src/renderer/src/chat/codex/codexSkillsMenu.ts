import type { CommandRow } from '../../../../shared/contracts'
import type { CommandGroup } from '../../../../shared/slashCommands'

/** Slice 73b (B6, P3): the `/` menu of a Codex session as data. A pick invokes the skill with `$name`, not `/name`. */

/** The group titles of a Codex skill, in the order the menu shows them (slice 73a, B5.2). */
export const SKILL_GROUP_ORDER: readonly string[] = ['Your skills', 'Project skills', 'Codex skills']

/** The sigil Codex uses to invoke a skill. */
export const SKILL_SIGIL = '$'

/** What a pick puts in the field: `$<name> `. */
export function skillPickText(name: string): string {
  return `${SKILL_SIGIL}${name} `
}

/** What a menu pick puts in the field: `$name ` in a Codex session, `/name ` otherwise. */
export function pickText(name: string, codex: boolean): string {
  return codex ? skillPickText(name) : `/${name} `
}

const az = (a: CommandRow, b: CommandRow): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)

/**
 * Rows by their `group`: Your skills, Project skills, Codex skills, then any other title as given (first seen first), then rows without
 * a group in today's groups ('Skills and commands', 'Built-in'). Empty groups are left out; rows are sorted by name.
 */
export function groupRows(rows: readonly CommandRow[]): Array<{ title: string; rows: CommandRow[] }> {
  const byTitle = new Map<string, CommandRow[]>()
  const plain: CommandRow[] = []
  const builtin: CommandRow[] = []
  for (const row of rows) {
    if (row.group === undefined || row.group === '') (row.builtin ? builtin : plain).push(row)
    else byTitle.set(row.group, [...(byTitle.get(row.group) ?? []), row])
  }
  const titles = [...SKILL_GROUP_ORDER.filter((t) => byTitle.has(t)), ...[...byTitle.keys()].filter((t) => !SKILL_GROUP_ORDER.includes(t))]
  const out = titles.map((title) => ({ title, rows: (byTitle.get(title) ?? []).sort(az) }))
  if (plain.length > 0) out.push({ title: 'Skills and commands', rows: plain.sort(az) })
  if (builtin.length > 0) out.push({ title: 'Built-in', rows: builtin.sort(az) })
  return out
}

/**
 * `matchCommands` of a Codex list: the titled groups of an empty query are replaced by the skill groups; a typed query stays the one
 * ranked, untitled group.
 */
export function codexGroups(matched: readonly CommandGroup[]): CommandGroup[] {
  if (matched.every((group) => group.title === null)) return [...matched]
  return groupRows(matched.flatMap((group) => group.rows))
}
