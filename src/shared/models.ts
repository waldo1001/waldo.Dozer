import type { ModelChoice, ModelList } from './contracts'

/** Slice 12. Shown before any session of a profile has asked the SDK (`Query.supportedModels()`, docs/SDK-FACTS.md). */
export const FALLBACK_NOTE = 'from the SDK once a session runs'

export const FALLBACK_MODELS: readonly ModelChoice[] = [
  { value: 'claude-opus-5-5', displayName: 'Claude Opus 5.5', description: 'Most capable, slowest, most expensive' },
  { value: 'claude-sonnet-5-5', displayName: 'Claude Sonnet 5.5', description: 'Balanced for everyday work' },
  { value: 'claude-haiku-5-5', displayName: 'Claude Haiku 5.5', description: 'Fastest and cheapest' }
]

export function fallbackModelList(): ModelList {
  return { models: FALLBACK_MODELS.map((m) => ({ ...m })), source: 'fallback', note: FALLBACK_NOTE }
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
      ...(row.resolvedModel ? { resolvedModel: row.resolvedModel } : {})
    }))
  return models.length > 0 ? { models, source: 'sdk', note: null } : fallbackModelList()
}
