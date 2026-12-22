import type { ModelChoice, ModelList } from '../../../../shared/contracts'

export interface ModelMenuEntry {
  /** null is the "Default" entry: Claude Code's own default (`setModel(undefined)`). */
  value: string | null
  label: string
  hint: string
}

const FAMILY_OF_NAME = /^(.+?)(?: \d+(?:\.\d+)*)?$/
const VERSION_OF_RESOLVED = /^claude-[a-z]+-(\d+)(?:-(\d+))?(?:-\d{8})?$/
const FIXED_ID = /^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-\d{8})?$/

/**
 * Slice 207. The row for a model. In a families list (Claude) only the exact value counts: a stored `claude-opus-5-5` is a fixed
 * version, not the `opus` row that follows. Otherwise (Codex, Copilot, Local) the exact value, else the row that resolves to it.
 */
function findRow(list: ModelList | null, current: string): ModelChoice | undefined {
  const models = list?.models ?? []
  const exact = models.find((m) => m.value === current)
  if (exact || list?.families === true) return exact
  return models.find((m) => m.resolvedModel === current)
}

/** Slice 207 (rule 11): `Opus (latest, now 5.6)` for a follow row, `Opus 5.5 (fixed)` for a fixed one; a list without families: the name and the cost word. */
export function modelEntryLabel(model: ModelChoice, families: boolean): string {
  if (!families) return model.costWord === undefined ? model.displayName : `${model.displayName} · ${model.costWord}` // slice 74c (B12.3): a Copilot model shows its cost word
  if (!model.follows) return `${model.displayName} (fixed)`
  const family = FAMILY_OF_NAME.exec(model.displayName)?.[1] ?? model.displayName
  const match = model.resolvedModel === undefined ? null : VERSION_OF_RESOLVED.exec(model.resolvedModel)
  if (!match) return `${family} (latest)`
  return `${family} (latest, now ${match[2] === undefined ? match[1] : `${match[1]}.${match[2]}`})`
}

/** Slice 207 (rule 12): a stored full id that no row has as its value, as a fixed version of its own; null when it is no model id. */
function unlistedFixedLabel(current: string): string | null {
  const match = FIXED_ID.exec(current)
  if (!match) return null
  const family = match[1]!
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${match[3] === undefined ? match[2] : `${match[2]}.${match[3]}`} (fixed)`
}

/**
 * What the menu shows as selected. Only the display: the stored value stays as it is, so a pinned id stays pinned. It must
 * be a value in `modelOptions`, because a `<select>` whose value matches no option shows its first option, Default.
 */
export function selectedModelValue(list: ModelList | null, current: string | null): string | null {
  if (current === null) return null
  return findRow(list, current)?.value ?? current
}

/** Default first (not with `hideDefault`), then the models (a Copilot model's label ends in ` · <cost word>`); a current value that no row covers is kept, so it is never silently dropped. */
export function modelOptions(list: ModelList | null, current: string | null, defaultHint = "Claude Code's own default model; follows new versions", hideDefault = false): ModelMenuEntry[] {
  // Slice 186c: a local model account runs only its one model; setModel(null) throws there, so its menu has no Default entry.
  const entries: ModelMenuEntry[] = hideDefault ? [] : [{ value: null, label: 'Default', hint: defaultHint }]
  const families = list?.families === true
  const models = list?.models ?? []
  // Slice 207: in a families list the follow rows come first, then the fixed versions, each group in SDK order.
  const ordered = families ? [...models.filter((m) => m.follows === true), ...models.filter((m) => m.follows !== true)] : models
  for (const model of ordered) entries.push({ value: model.value, label: modelEntryLabel(model, families), hint: model.description })
  if (current !== null && !findRow(list, current)) {
    const fixed = families ? unlistedFixedLabel(current) : null
    entries.push(fixed === null ? { value: current, label: `${current} (current)`, hint: 'Not in the list of models' } : { value: current, label: fixed, hint: 'A fixed version' })
  }
  return entries
}

/** Short text for a header or a chip. */
export function modelLabel(list: ModelList | null, value: string | null): string {
  if (value === null) return 'Default model'
  const row = findRow(list, value)
  if (row) return list?.families === true ? modelEntryLabel(row, true) : row.displayName
  return (list?.families === true ? unlistedFixedLabel(value) : null) ?? value
}
