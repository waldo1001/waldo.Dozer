/**
 * Slice 97a (B1.1, P10): the tokens of a session are input plus output, cache reads and writes excluded. Pure: a figure the runtime
 * reported in, a number or null out.
 */

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
const present = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Claude: `modelUsage` of a `result` is cumulative across turns, subagents included. Null when it is not an object or has no entries. */
export function claudeTokens(modelUsage: unknown): number | null {
  if (!isObject(modelUsage)) return null
  const entries = Object.values(modelUsage)
  if (entries.length === 0) return null
  return entries.reduce<number>((sum, usage) => (isObject(usage) ? sum + count(usage['inputTokens']) + count(usage['outputTokens']) : sum), 0)
}

/** Codex: `thread/tokenUsage/updated` params; the `total` breakdown, input without the cached part, plus output (reasoning is not added). */
export function codexTokens(params: unknown): number | null {
  if (!isObject(params) || !isObject(params['tokenUsage'])) return null
  const total = params['tokenUsage']['total']
  if (!isObject(total) || !present(total['inputTokens']) || !present(total['outputTokens'])) return null
  return total['inputTokens'] - count(total['cachedInputTokens']) + total['outputTokens']
}

/** Copilot: the data of one `assistant.usage` event. */
export function copilotCallTokens(data: unknown): number | null {
  if (!isObject(data) || !present(data['inputTokens']) || !present(data['outputTokens'])) return null
  return data['inputTokens'] + data['outputTokens']
}

/** Per live process: turns a cumulative figure into the part that is new. */
export class TokenCounter {
  private last: number

  /** `initial`: what a resumed process already counts as its own past (the total the session had when it was reopened). */
  constructor(initial = 0) {
    this.last = initial
  }

  /** The first call returns the whole value; a value lower than the last one (but not 0) is a reset (a new process) and counts whole. */
  cumulative(reported: number): number {
    // A zeroed report (a crash or startup error result carries no usage) counts nothing and is no reset: the next real total still includes the past.
    if (reported === 0) return 0
    const delta = reported >= this.last ? reported - this.last : reported
    this.last = reported
    return delta
  }

  /** A figure that is already a delta (Copilot's one model call): returned unchanged. */
  add(delta: number): number {
    return delta
  }
}
