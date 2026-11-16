import type { ModelChoice, ModelList } from '../../../../shared/contracts'

/** Slice 68c, B12.3 (P19): the pure rules of the `Effort` menu. `null` as a value always means the model's own default. */
export interface EffortEntry {
  value: string
  label: string
  hint: string
}

/** The efforts of a model in the order Codex gave them, the default one suffixed ` (default)`; empty when the model has none. */
export function effortOptions(choice: ModelChoice | undefined): EffortEntry[] {
  return (choice?.efforts ?? []).map((e) => ({ value: e.value, label: e.value === choice?.defaultEffort ? `${e.value} (default)` : e.value, hint: e.description }))
}

/** The row the menu belongs to: the selected model; with none chosen, the first of the list (a Codex list puts the account default first). */
export function effortChoiceOf(list: ModelList | null, model: string | null): ModelChoice | undefined {
  const models = list?.models ?? []
  return model === null ? models[0] : models.find((m) => m.value === model)
}

/** What the menu shows as selected: the stored effort when the model offers it, else the model's default (so a model change shows the new default). */
export function selectedEffort(choice: ModelChoice | undefined, value: string | null): string {
  const offered = (choice?.efforts ?? []).some((e) => e.value === value)
  return offered && value !== null ? value : (choice?.defaultEffort ?? '')
}

/** What is sent for a pick: the default entry is `null` (follow the model), any other entry itself. */
export function effortToSend(choice: ModelChoice | undefined, picked: string): string | null {
  return picked === choice?.defaultEffort ? null : picked
}
