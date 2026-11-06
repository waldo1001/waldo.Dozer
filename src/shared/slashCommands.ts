import type { CommandRow } from './contracts'

/**
 * Slice 42 (decisions 268-290): the pure part of the slash command menu. Used by the main process (`toCommandRows`, `refusedCommand`)
 * and by the menu (`slashQuery`, `matchCommands`).
 */

/**
 * Built-in commands the menu does not list (decision 284, P17): internals, commands that only make sense in the terminal, commands
 * that do nothing in the Agent SDK, and commands out of step with Claunes' own UI (`model` and `rename` change only the CLI's state;
 * `clear`, `reset` and `new` start a new session id, see `refusedCommand`). Only rows with `builtin === true` are hidden, and every
 * `__`-prefixed built-in. They still run if typed, except those three. Re-check this list when the SDK moves
 * (docs/SDK-FACTS.md, "Slash commands (slice 42)").
 */
export const HIDDEN_BUILTINS: ReadonlySet<string> = new Set([
  'clear',
  'reset',
  'new',
  'workflow-launch-exec',
  'doctor',
  'color',
  'focus',
  'reload-plugins',
  'fast',
  'agents',
  'model',
  'rename'
])

interface RawCommand {
  name: string
  description: string
  argumentHint?: string
  aliases?: string[]
  builtin?: boolean
}

/** B2: the SDK's `SlashCommand[]` as menu rows: hidden built-ins dropped, rows sharing a name reduced to the built-in one (else the first). */
export function toCommandRows(list: readonly RawCommand[]): CommandRow[] {
  const byName = new Map<string, CommandRow>()
  for (const raw of list) {
    const builtin = raw.builtin === true
    if (builtin && (HIDDEN_BUILTINS.has(raw.name) || raw.name.startsWith('__'))) continue
    const existing = byName.get(raw.name)
    if (existing && (existing.builtin || !builtin)) continue
    byName.set(raw.name, { name: raw.name, description: raw.description, argumentHint: raw.argumentHint ?? '', builtin, aliases: raw.aliases ?? [] })
  }
  return [...byName.values()]
}

/** B9: the text after a leading `/`, while the message is still one word; `null` for anything else (untrimmed text). */
export function slashQuery(text: string): string | null {
  const match = /^\/(\S*)$/.exec(text)
  return match ? match[1]! : null
}

export interface CommandGroup {
  title: string | null
  rows: CommandRow[]
}

const az = (a: string, b: string): number => {
  const c = a.localeCompare(b, 'en', { sensitivity: 'base' })
  return c !== 0 ? c : a < b ? -1 : a > b ? 1 : 0
}

function rank(row: CommandRow, query: string): number | null {
  const name = row.name.toLowerCase()
  const afterColon = name.includes(':') ? name.slice(name.indexOf(':') + 1) : null
  const aliases = row.aliases.map((a) => a.toLowerCase())
  if (name.startsWith(query) || (afterColon !== null && afterColon.startsWith(query)) || aliases.some((a) => a.startsWith(query))) return 0
  if (name.includes(query) || aliases.some((a) => a.includes(query))) return 1
  if (row.description.toLowerCase().includes(query)) return 2
  return null
}

/** B11: the rows for the text typed after `/`. Empty query: two groups, non-built-in first; otherwise one untitled group by rank, then A-Z. */
export function matchCommands(rows: readonly CommandRow[], query: string): CommandGroup[] {
  const needle = query.toLowerCase()
  if (needle === '') {
    const own = rows.filter((r) => !r.builtin).sort((a, b) => az(a.name, b.name))
    const builtin = rows.filter((r) => r.builtin).sort((a, b) => az(a.name, b.name))
    const groups: CommandGroup[] = []
    if (own.length > 0) groups.push({ title: 'Skills and commands', rows: own })
    if (builtin.length > 0) groups.push({ title: 'Built-in', rows: builtin })
    return groups
  }
  const ranked: { row: CommandRow; rank: number }[] = []
  for (const row of rows) {
    const r = rank(row, needle)
    if (r !== null) ranked.push({ row, rank: r })
  }
  ranked.sort((a, b) => a.rank - b.rank || az(a.row.name, b.row.name))
  return ranked.length === 0 ? [] : [{ title: null, rows: ranked.map((r) => r.row) }]
}

/** B7: `/clear`, `/reset` and `/new` (any case) at the start of a message, as typed; they move to a new session id, which Claunes does not track (decision 275). */
export function refusedCommand(text: string): string | null {
  const match = /^\/(?:clear|reset|new)(?=\s|$)/i.exec(text)
  return match ? match[0] : null
}
