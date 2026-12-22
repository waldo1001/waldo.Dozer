import type { ModelChoice, ModelList } from './contracts'

/** Slice 12. Shown before any session of a profile has asked the SDK (`Query.supportedModels()`, docs/SDK-FACTS.md). */
export const FALLBACK_NOTE = 'from the SDK once a session runs'

export const FALLBACK_MODELS: readonly ModelChoice[] = [
  // Slice 207: aliases, not full ids: Claude Code resolves each to the newest version of its family.
  { value: 'opus', displayName: 'Opus', description: 'Most capable, slowest, most expensive', follows: true },
  { value: 'sonnet', displayName: 'Sonnet', description: 'Balanced for everyday work', follows: true },
  { value: 'haiku', displayName: 'Haiku', description: 'Fastest and cheapest', follows: true }
]

export function fallbackModelList(): ModelList {
  return { models: FALLBACK_MODELS.map((m) => ({ ...m })), source: 'fallback', note: FALLBACK_NOTE, families: true }
}

/** The part of the SDK's `ModelInfo` that is read (sdk.d.ts: ModelInfo). */
export interface SdkModelRow {
  value: string
  resolvedModel?: string
  displayName?: string
  description?: string
}

/**
 * Maps the SDK's rows. The row `default` is dropped: the pickers always have their own Default entry, which calls
 * `setModel(undefined)` (sdk.d.ts: "or undefined to use the default"). Nothing usable left: the fallback list.
 */
export function modelListFromSdk(rows: readonly SdkModelRow[]): ModelList {
  const models: ModelChoice[] = rows
    .filter((row) => typeof row.value === 'string' && row.value.length > 0 && row.value !== 'default')
    .map((row) => ({
      value: row.value,
      displayName: row.displayName ? row.displayName : row.value,
      description: row.description ?? '',
      ...(row.resolvedModel ? { resolvedModel: row.resolvedModel } : {}),
      // Slice 207: an alias row (not a full `claude-...` id) follows the newest version of its family.
      ...(row.value.startsWith('claude-') ? {} : { follows: true })
    }))
  return models.length > 0 ? { models, source: 'sdk', note: null, families: true } : fallbackModelList()
}
