import type { ModelChoice, ModelList } from '../../../../shared/contracts'

export interface ModelMenuEntry {
  /** null is the "Default" entry: Claude Code's own default (`setModel(undefined)`). */
  value: string | null
  label: string
  hint: string
}

/** The row for a model: the exact value, else the alias row that resolves to it (a stored `claude-opus-5-5` under `opus`). */
function findRow(list: ModelList | null, current: string): ModelChoice | undefined {
  const models = list?.models ?? []
  return models.find((m) => m.value === current) ?? models.find((m) => m.resolvedModel === current)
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
export function modelOptions(list: ModelList | null, current: string | null, defaultHint = "Claude Code's own default model", hideDefault = false): ModelMenuEntry[] {
  // Slice 186c: a local model account runs only its one model; setModel(null) throws there, so its menu has no Default entry.
  const entries: ModelMenuEntry[] = hideDefault ? [] : [{ value: null, label: 'Default', hint: defaultHint }]
  for (const model of list?.models ?? []) entries.push({ value: model.value, label: model.costWord === undefined ? model.displayName : `${model.displayName} · ${model.costWord}`, hint: model.description }) // slice 74c (B12.3): a Copilot model shows its cost word
  if (current !== null && !findRow(list, current)) entries.push({ value: current, label: `${current} (current)`, hint: 'Not in the list of models' })
  return entries
}

/** Short text for a header or a chip. */
export function modelLabel(list: ModelList | null, value: string | null): string {
  if (value === null) return 'Default model'
  return findRow(list, value)?.displayName ?? value
}
