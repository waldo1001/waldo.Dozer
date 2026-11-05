import type { ModelList } from '../../../../shared/contracts'

export interface ModelMenuEntry {
  /** null is the "Default" entry: Claude Code's own default (`setModel(undefined)`). */
  value: string | null
  label: string
  hint: string
}

/** Default first, then the models; a current value that is not in the list is kept, so it is never silently dropped. */
export function modelOptions(list: ModelList | null, current: string | null): ModelMenuEntry[] {
  const entries: ModelMenuEntry[] = [{ value: null, label: 'Default', hint: "Claude Code's own default model" }]
  for (const model of list?.models ?? []) entries.push({ value: model.value, label: model.displayName, hint: model.description })
  if (current !== null && !entries.some((e) => e.value === current)) entries.push({ value: current, label: `${current} (current)`, hint: 'Not in the list of models' })
  return entries
}

/** Short text for a header or a chip. */
export function modelLabel(list: ModelList | null, value: string | null): string {
  if (value === null) return 'Default model'
  return list?.models.find((m) => m.value === value)?.displayName ?? value
}
